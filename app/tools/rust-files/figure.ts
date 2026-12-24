import type { AssetFile, AssetObject } from './asset-source'
import type { AssetLibrary } from './library'
import { type AssetKey, assetKey } from './unity/asset-database'
import { type ClipData, crc32, joinClips } from './unity/clip'
import type { MaterialData } from './unity/material'
import { UnityRandom } from './unity/random'
import type { PPtr } from './unity/serialized-file'

/**
 * Players the way the game puts them together: a skeleton, a body picked by the Steam ID, and the clothes
 * they wear, each with their own say in what they cover.
 */

export interface FigureRequest {
  steamId: string
  /** Short names of the items in the clothing slots. */
  clothing: string[]
}

export interface FigureBone {
  name: string
  /** Index of the bone it hangs on, always before it. -1 for the root. */
  parent: number
  position: [number, number, number]
  rotation: [number, number, number, number]
  scale: [number, number, number]
}

export interface FigureMaterial {
  /** Materials with the same id look the same. */
  id: string
  data: MaterialData
}

export interface FigurePart {
  name: string
  mesh: AssetKey
  /** One per submesh, null where it draws nothing. */
  materials: (FigureMaterial | null)[]
  /** The bones the mesh's own bone numbers stand for. A single one, for a mesh that doesn't bend. */
  bones: number[]
  castsShadow: boolean
  /** Who wears it doesn't see it on themselves, like a hat. */
  isUnseen: boolean
}

/** A piece of clothing the game has. */
export interface Garment {
  shortName: string
  name: string
  /** What it covers, a bit for each part of the body. Two pieces can't share one in the same layer. */
  over: number
  under: number
  isBackpack: boolean
  place: GarmentPlace
}

export type GarmentPlace = 'head' | 'body' | 'hands' | 'legs' | 'feet' | 'suit' | 'back'

export interface FigureData {
  bones: FigureBone[]
  parts: FigurePart[]
  /** Tracks name bones by index here. */
  idle: ClipData | null
  /** Clothing that has no model in these files. */
  missing: string[]
  /** Degrees who wears this leans back further to see their own legs. */
  leanBack: number
}

const PLAYER = 'assets/prefabs/player/player_model.prefab'
/** What someone on foot can do. The rest is gestures, vehicles and weapons. */
const MOVES = /^3p_(idle_unarmed|idle_turn_(left|right)_\d+|crouch_(idle|[NESW]{1,2}|turn_(left|right)_\d+)|jog_[NESW]{1,2}|sprint|jump(_[NESW]|_midair)?|swim_N|swim_treadWater(_[NESW]{1,2})?|climb_(up|down|left|right|idle))$/
const CONTENT = 'shared/content.bundle'
/** Standing around in the inventory screen: the file and the clips in it. The game goes through the first four. */
const IDLE_CLIPS: [path: string, names: string[]][] = [
  ['assets/content/player/animations/playerupdateanims/misc/cinematics/3p_inventory_idle_03.fbx', ['3p_inventory_idle_11_a', '3p_inventory_idle_11_b', '3p_inventory_idle_11_c', '3p_inventory_idle_11_d']],
  ['assets/content/player/animations/rustplayer@preview_idle.fbx', ['preview_idle']],
]

const CLASS_GAMEOBJECT = 1
const CLASS_MESHRENDERER = 23
const CLASS_MESHFILTER = 33
const CLASS_MONOBEHAVIOUR = 114
const CLASS_SKINNEDMESHRENDERER = 137
const CLASS_LODGROUP = 205
const SHADOWS_ONLY = 3

/** Wearable.RemoveSkin */
const enum Skin {
  Torso = 1,
  Feet = 2,
  Hands = 4,
  Legs = 8,
  Head = 16,
}

/** Wearable.OccupationSlots, put together. */
const COVERS = { head: 0x180007, body: 0x1f8, hands: 0x600, legs: 0x1f800, feet: 0x60000 }

/** HairType. The game's fifth is never drawn here. */
const enum Hair {
  Head,
  Eyebrow,
  Facial,
  Armpit,
}

/** PlayerModelSkin.SkinMaterialType: which of the skin set's materials a renderer takes. */
const SKIN_MATERIALS = ['HeadMaterial', 'EyeMaterial', 'BodyMaterial'] as const

interface ModelNode {
  name: string
  parent: number
  bone: Omit<FigureBone, 'name' | 'parent'>
  gameObject: bigint
  isActive: boolean
}

interface ModelRenderer {
  node: number
  data: any
  mesh: PPtr | null
  isSkinned: boolean
  skinMaterial: number | null
}

interface Conditional {
  min: Set<bigint>
  max: Set<bigint>
  /** 0 looks for clothes under this one, 1 over it. */
  direction: number
  slots: number
}

/** A prefab of a body part or of clothing. */
interface Model {
  path: string
  file: AssetFile
  nodes: ModelNode[]
  /** Transform to node. */
  byTransform: Map<bigint, number>
  renderers: ModelRenderer[]
  wearable: any
  conditionals: Conditional[]
  hiddenByBackpack: Set<bigint>
}

/** Everything the game works out from a Steam ID (BasePlayer.GetPlayerRandomBodyDetails). */
export function lookOf(steamId: string) {
  const random = (seed: bigint, skip = 0) => {
    const source = new UnityRandom(Number(BigInt.asUintN(32, BigInt(steamId) + seed)))
    for (let i = 0; i < skip; i++) {
      source.next()
    }
    return source.next()
  }
  return {
    isFemale: random(4332n) > 0.5,
    skin: random(3975n, 2),
    mesh: random(2647n),
    meshSub: random(4687n),
    hair: random(6338n),
    dye: random(8471n),
    eye: random(7213n, 2),
  }
}

/** How the game turns a number from 0 to 1 into an entry of a list. */
const pickFrom = <T>(list: T[], part: number): T | undefined => list[Math.min(Math.max(Math.floor(part * list.length), 0), list.length - 1)]

const isSet = (pointer: PPtr | null | undefined): pointer is PPtr => !!pointer && pointer.m_PathID !== 0n

export class FigureReader {
  private readonly models = new Map<string, Promise<Model | null>>()
  private readonly materials = new Map<AssetKey, Promise<MaterialData | null>>()
  private guids: Promise<Map<string, string>> | null = null
  private items: Promise<{ wearables: Map<string, WearableItem>; placed: Record<string, string> }> | null = null
  private clip: Promise<ClipData | null> | null = null
  private closet: Promise<Garment[]> | null = null

  constructor(private readonly library: AssetLibrary) {}

  private get db() {
    return this.library.db
  }

  async read(request: FigureRequest): Promise<FigureData> {
    const player = await this.model(PLAYER)
    if (!player) {
      throw new Error('These files don’t have Rust’s player in them')
    }
    const look = lookOf(request.steamId)
    const skinSet = await this.skinSet(player, look)

    const missing: string[] = []
    const worn: Model[] = []
    const { wearables: items } = await this.readItems()
    for (const shortName of request.clothing) {
      const paths = items.get(shortName)
      const model = paths && ((look.isFemale && paths.female && (await this.model(paths.female))) || (await this.model(paths.male)))
      if (!model) {
        missing.push(shortName)
      } else if (!model.wearable?.HideInPlayerPreview) {
        worn.push(model)
      }
    }
    const flags = (field: 'removeSkin' | 'removeHair') => worn.reduce((all, x) => all | (x.wearable?.[field] ?? 0), 0)
    const removedSkin = flags('removeSkin')
    const removedHair = flags('removeHair')
    const deform = worn.reduce((most, x) => Math.max(most, x.wearable?.deformHair ?? 0), 0)

    const figure = new FigureBuilder(player)
    const add = async (model: Model | null, material: (key: AssetKey | null, renderer: ModelRenderer, slot: number) => Promise<FigureMaterial | null>, mesh?: (key: AssetKey) => Promise<AssetKey>) => {
      if (!model) {
        return
      }
      for (const renderer of visibleRenderers(model, worn)) {
        const resolved = await this.keyOf(model.file, renderer.mesh)
        if (!resolved) {
          continue
        }
        const pointers: PPtr[] = renderer.data.m_Materials ?? []
        const materials = await Promise.all(pointers.map(async (x, slot) => material(await this.keyOf(model.file, x), renderer, slot)))
        const bones = figure.bonesOf(model, renderer)
        if (bones.length && materials.some((x) => x)) {
          figure.parts.push({ name: model.nodes[renderer.node].name, mesh: mesh ? await mesh(resolved) : resolved, materials, bones, castsShadow: renderer.data.m_CastShadows !== 0, isUnseen: isUnseen(model, renderer) })
        }
      }
    }

    const caps = await this.hairCaps(skinSet, look)
    const brightness = lerp(skinSet.data.MinSkinBrightness ?? 1, skinSet.data.MaxSkinBrightness ?? 1, look.skin)
    const eyeBrightness = lerp(skinSet.data.MinEyeBrightness ?? 1, skinSet.data.MaxEyeBrightness ?? 1, look.skin)
    const eyeTint = await this.eyeColour(skinSet, look.eye)

    /** Skin takes the material of the player's own skin set. Anything else keeps what it came with. */
    const dressed = async (key: AssetKey | null, renderer: ModelRenderer, slot: number): Promise<FigureMaterial | null> => {
      const own = key ? await this.material(key) : null
      const isEye = own?.shader === 'Core/Skin' && /_Eyes\b/.test(own.name)
      const type = isEye ? 1 : slot === 0 ? renderer.skinMaterial : null
      if (type === null) {
        return own && key ? { id: key, data: own } : null
      }
      const skinKey = await this.keyOf(skinSet.file, skinSet.data[SKIN_MATERIALS[type] ?? 'BodyMaterial'])
      const skin = skinKey ? await this.material(skinKey) : null
      if (!skin || !skinKey) {
        return own && key ? { id: key, data: own } : null
      }
      const data: MaterialData = { ...skin, floats: { ...skin.floats }, colors: { ...skin.colors }, textures: { ...skin.textures } }
      if (type === 1) {
        data.floats._BaseColorBrightness = eyeBrightness
        data.colors._BaseColorTint = eyeTint
      } else {
        data.floats._BaseColorBrightness = brightness
        if (type === 0) {
          Object.assign(data.colors, caps.colors)
          Object.assign(data.textures, caps.textures)
        }
      }
      return { id: `${skinKey}#${request.steamId}`, data }
    }

    // The game's own censored variants: the same body in underwear.
    const body: [Skin, string][] = [
      [Skin.Head, 'Head'],
      [Skin.Torso, 'CensoredTorso'],
      [Skin.Hands, 'Hands'],
      [Skin.Legs, 'CensoredLegs'],
      [Skin.Feet, 'Feet'],
    ]
    for (const [flag, field] of body) {
      if ((removedSkin & flag) === 0) {
        await add(await this.modelOfGuid(skinSet.data[field]?.guid), dressed)
      }
    }
    for (const type of [Hair.Head, Hair.Eyebrow, Hair.Facial, Hair.Armpit]) {
      if (removedHair & (1 << type)) {
        continue
      }
      const hair = await this.hair(skinSet, look, type)
      if (!hair) {
        continue
      }
      await add(
        await this.modelOfGuid(hair.entry.HairPrefab?.guid),
        async (key) => {
          const own = key ? await this.material(key) : null
          return own && key ? { id: `${key}#${hair.dyeKey}`, data: dyed(own, hair.dye, hair.copied) } : null
        },
        type === Hair.Head && deform ? (key) => this.deformedHair(hair, key, deform) : undefined
      )
    }
    for (const model of worn) {
      await add(model, dressed)
    }

    return { bones: figure.bones, parts: figure.parts, idle: await this.idle(figure.bones), missing, leanBack: worn.reduce((most, x) => Math.max(most, x.wearable?.ExtraLeanBack ?? 0), 0) }
  }

  /** The clips that move someone on foot, by name. Their tracks name bones by index, which are the same for every figure. */
  async moves(): Promise<Record<string, ClipData>> {
    const player = await this.model(PLAYER)
    if (!player) {
      return {}
    }
    const { bones } = new FigureBuilder(player)
    const out: Record<string, ClipData> = {}
    for (const { name, key } of await this.library.animations(PLAYER)) {
      const clip = MOVES.test(name) && !out[name] ? await this.library.clip(key).catch(() => null) : null
      if (clip) {
        out[name] = onBones(clip, bones)
      }
    }
    return out
  }

  // ---------- What there is to wear ----------

  /** Everything players can put on. */
  wardrobe(): Promise<Garment[]> {
    this.closet ??= this.readWardrobe()
    this.closet.catch(() => (this.closet = null))
    return this.closet
  }

  private async readWardrobe() {
    const out: Garment[] = []
    for (const [shortName, { male, name, isHidden }] of (await this.readItems()).wearables) {
      const found = male && !isHidden ? await this.library.prefabRoot(male).catch(() => null) : null
      const owner = found && (await this.follow(found.file, (await found.file.read(found.root)).m_GameObject))
      const script = owner && (await this.scripts(owner.file, owner.data)).find((x) => x.script === 'Wearable')
      if (!script) {
        continue
      }
      const data = await owner.file.read(script.info)
      if (data.HideInPlayerPreview) {
        continue
      }
      const over: number = data.occupationOver ?? 0
      const under: number = data.occupationUnder ?? 0
      out.push({ shortName, name: name || shortName, over, under, isBackpack: !!data.IsBackpack, place: placeOf(over | under, data) })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  // ---------- The body ----------

  private async follow(file: AssetFile, pointer: PPtr | null | undefined) {
    const found = isSet(pointer) ? await this.db.resolve(file, pointer) : null
    return found ? { file: found.file, data: await found.file.read(found.info), key: assetKey(found.file, found.info.pathID) } : null
  }

  private async keyOf(file: AssetFile, pointer: PPtr | null | undefined): Promise<AssetKey | null> {
    const found = isSet(pointer) ? await this.db.resolve(file, pointer) : null
    return found ? assetKey(found.file, found.info.pathID) : null
  }

  private async skinSet(player: Model, look: ReturnType<typeof lookOf>) {
    const model = await this.playerModel(player)
    const collection = await this.follow(player.file, look.isFemale ? model.FemaleSkin : model.MaleSkin)
    const sub = collection && (await this.follow(collection.file, pickFrom<PPtr>(collection.data.Skins ?? [], look.mesh)))
    const set = sub && (await this.follow(sub.file, pickFrom<PPtr>(sub.data.SubSkins ?? [], look.meshSub)))
    if (!set) {
      throw new Error('The player’s body isn’t where it used to be in Rust’s files')
    }
    return set
  }

  private async playerModel(player: Model) {
    const root = await player.file.read(player.file.getObject(player.nodes[0].gameObject)!)
    for (const { info, script } of await this.scripts(player.file, root)) {
      if (script === 'PlayerModel') {
        return player.file.read(info)
      }
    }
    throw new Error('The player’s body isn’t where it used to be in Rust’s files')
  }

  private async eyeColour(skinSet: { file: AssetFile; data: any }, part: number): Promise<[number, number, number, number]> {
    const colours = await this.follow(skinSet.file, skinSet.data.EyeColours)
    const tint = pickFrom<any>(colours?.data.Colours ?? [], part)?.Tint
    return tint ? [tint.r, tint.g, tint.b, 1] : [1, 1, 1, 1]
  }

  // ---------- Hair ----------

  private async hair(skinSet: { file: AssetFile; data: any }, look: ReturnType<typeof lookOf>, type: Hair) {
    const collection = await this.follow(skinSet.file, skinSet.data.HairCollection)
    const list: any[] = (collection?.data as any)?.[['Head', 'Eyebrow', 'Facial', 'Armpit'][type]] ?? []
    const entry = pickFrom(list, new UnityRandom(Math.floor(Math.fround(look.hair * 100000)) + type).next())
    if (!collection || !entry) {
      return null
    }
    const dyes = await this.follow(collection.file, entry.HairDyeCollection)
    const variation = pickFrom<any>(dyes?.data.Variations ?? [], look.dye)
    const dyeKey = dyes && variation ? await this.keyOf(dyes.file, variation.sourceMaterial) : null
    return {
      entry,
      set: await this.follow(collection.file, entry.HairSet),
      dyes,
      variation,
      dyeKey: dyeKey ?? '',
      dye: dyeKey ? await this.material(dyeKey) : null,
      copied: (variation?.copyProperties ?? 0) as number,
    }
  }

  /** Short hair and stubble painted on the head, under the hair that is modelled. */
  private async hairCaps(skinSet: { file: AssetFile; data: any }, look: ReturnType<typeof lookOf>) {
    const colors: MaterialData['colors'] = {}
    const textures: MaterialData['textures'] = {}
    for (const [type, uv] of [
      [Hair.Head, 'UV1'],
      [Hair.Facial, 'UV2'],
    ] as const) {
      const hair = await this.hair(skinSet, look, type)
      if (!hair?.set || !hair.dyes?.data.applyCap || !hair.variation) {
        continue
      }
      const mask = await this.keyOf(hair.dyes.file, hair.dyes.data.capMask)
      const color = hair.variation.capBaseColor
      if (mask) {
        colors[`_HairBaseColor${uv}`] = [color.r, color.g, color.b, color.a]
        textures[`_HairPackedMap${uv}`] = { key: mask, scale: [1, 1], offset: [0, 0] }
      }
    }
    return { colors, textures }
  }

  /** Hair pressed flat by a hat: each hair comes in a shape per kind of hat. */
  private async deformedHair(hair: { set: { file: AssetFile; data: any } | null }, key: AssetKey, deform: number): Promise<AssetKey> {
    const { set } = hair
    for (const entry of set?.data.MeshReplacements ?? []) {
      if ((await this.keyOf(set!.file, entry.Find)) === key) {
        return (await this.keyOf(set!.file, entry.ReplaceShapes?.[deform - 1])) ?? key
      }
    }
    return key
  }

  // ---------- Prefabs ----------

  private material(key: AssetKey) {
    let pending = this.materials.get(key)
    if (!pending) {
      pending = this.library.material(key).catch(() => null)
      this.materials.set(key, pending)
    }
    return pending
  }

  /** GUIDs of the prefabs in GameManifest, which entities and items point at. */
  private prefabGuids() {
    this.guids ??= (async () => {
      const out = new Map<string, string>()
      const key = await this.library.containerAsset(CONTENT, 'assets/manifest.asset')
      const found = key ? await this.db.resolveKey(key) : null
      for (const entry of found ? ((await found.file.read(found.info)).prefabProperties ?? []) : []) {
        out.set(entry.guid, entry.name)
      }
      return out
    })()
    return this.guids
  }

  private async modelOfGuid(guid: string | undefined) {
    const path = guid && (await this.prefabGuids()).get(guid)
    return path ? this.model(path) : null
  }

  private async scripts(file: AssetFile, gameObject: any) {
    const out: { info: AssetObject; script: string }[] = []
    for (const { component } of gameObject.m_Component ?? []) {
      const info = component.m_FileID === 0 ? file.getObject(component.m_PathID) : undefined
      if (info) {
        out.push({ info, script: info.classID === CLASS_MONOBEHAVIOUR ? await this.db.scriptName(file, info) : '' })
      }
    }
    return out
  }

  /** What the game calls the things players put down, by the path of their prefab. */
  async placedNames() {
    return (await this.readItems()).placed
  }

  /** The prefabs each piece of clothing puts on the player, by the item's short name, and the names of what is put down. */
  private readItems() {
    this.items ??= (async () => {
      const wearables = new Map<string, WearableItem>()
      const placed: Record<string, string> = {}
      const guids = await this.prefabGuids()
      for (const key of await this.library.itemAssets()) {
        const found = await this.db.resolveKey(key)
        if (found?.info.classID !== CLASS_GAMEOBJECT) {
          continue
        }
        const { file } = found
        const scripts = await this.scripts(file, await file.read(found.info))
        const wearable = scripts.find((x) => x.script === 'ItemModWearable')
        const deployable = scripts.find((x) => x.script === 'ItemModDeployable')
        const definition = scripts.find((x) => x.script === 'ItemDefinition')
        if (!definition || (!wearable && !deployable)) {
          continue
        }
        const { shortname, displayName, hidden } = await file.read(definition.info)
        const name = displayName?.legacyEnglish ?? displayName?.english ?? ''
        if (deployable) {
          const path = guids.get((await file.read(deployable.info)).entityPrefab?.guid)?.toLowerCase()
          // Skins and leftovers of the same thing are hidden. The plain one has the name people know.
          if (path && name && (!hidden || !placed[path])) {
            placed[path] = name
          }
        }
        if (wearable) {
          const { entityPrefab, entityPrefabFemale } = await file.read(wearable.info)
          wearables.set(shortname, { male: guids.get(entityPrefab?.guid) ?? '', female: guids.get(entityPrefabFemale?.guid) ?? '', name, isHidden: !!hidden })
        }
      }
      return { wearables, placed }
    })()
    return this.items
  }

  private model(path: string) {
    let pending = this.models.get(path)
    if (!pending) {
      pending = this.readModel(path)
      this.models.set(path, pending)
    }
    return pending
  }

  private async readModel(path: string): Promise<Model | null> {
    const found = await this.library.prefabRoot(path)
    if (!found) {
      return null
    }
    const { file } = found
    const model: Model = { path, file, nodes: [], byTransform: new Map(), renderers: [], wearable: null, conditionals: [], hiddenByBackpack: new Set() }
    const nearest = new Set<bigint>()
    const farther = new Set<bigint>()

    const visit = async (transformInfo: AssetObject, parent: number, isActive: boolean) => {
      const transform = await file.read(transformInfo)
      const objectInfo = file.getObject(transform.m_GameObject.m_PathID)
      if (!objectInfo || !transform.m_LocalPosition) {
        return
      }
      const object = await file.read(objectInfo)
      const index = model.nodes.length
      const { m_LocalPosition: p, m_LocalRotation: q, m_LocalScale: s } = transform
      // Prefabs are stored switched off; only what is below the root counts.
      const isOn = parent === -1 || (isActive && !!object.m_IsActive)
      model.nodes.push({
        name: object.m_Name,
        parent,
        bone: parent === -1 ? { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } : { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w], scale: [s.x, s.y, s.z] },
        gameObject: objectInfo.pathID,
        isActive: isOn,
      })
      model.byTransform.set(transformInfo.pathID, index)

      let mesh: PPtr | null = null
      let renderer: ModelRenderer | null = null
      let skinMaterial: number | null = null
      for (const { info, script } of await this.scripts(file, object)) {
        if (info.classID === CLASS_MESHFILTER) {
          mesh = (await file.read(info)).m_Mesh
        } else if (info.classID === CLASS_MESHRENDERER || info.classID === CLASS_SKINNEDMESHRENDERER) {
          const data = await file.read(info)
          data.pathID = info.pathID
          renderer = { node: index, data, mesh: data.m_Mesh ?? null, isSkinned: info.classID === CLASS_SKINNEDMESHRENDERER, skinMaterial: null }
        } else if (info.classID === CLASS_LODGROUP) {
          const lods: any[] = (await file.read(info)).m_LODs ?? []
          lods.forEach((lod, level) => {
            for (const x of lod.renderers ?? []) {
              ;(level === 0 ? nearest : farther).add(x.renderer.m_PathID)
            }
          })
        } else if (script === 'Wearable' && parent === -1) {
          model.wearable = await file.read(info)
        } else if (script === 'PlayerModelSkin') {
          skinMaterial = (await file.read(info)).MaterialType
        } else if (script === 'WearableNotifyConditionalClothing') {
          const data = await file.read(info)
          const ids = (list: PPtr[] | undefined) => new Set((list ?? []).map((x) => x.m_PathID))
          model.conditionals.push({ min: ids(data.MinClothing), max: ids(data.MaxClothing), direction: data.checkForClothing, slots: data.occupationSlot })
        } else if (script === 'WearableNotifyHasBackpack') {
          for (const x of (await file.read(info)).ObjectsToHide ?? []) {
            model.hiddenByBackpack.add(x.m_PathID)
          }
        }
      }
      if (renderer) {
        model.renderers.push({ ...renderer, mesh: renderer.mesh ?? mesh, skinMaterial })
      }
      for (const child of transform.m_Children ?? []) {
        const info = child.m_FileID === 0 ? file.getObject(child.m_PathID) : undefined
        if (info) {
          await visit(info, index, isOn)
        }
      }
    }
    await visit(found.root, -1, true)

    // Only the finest level of detail. A few prefabs leave levels out of their LOD group, so the name counts too.
    model.renderers = model.renderers.filter((x) => {
      if (x.data.m_CastShadows === SHADOWS_ONLY || (!x.data.m_Enabled && x.skinMaterial === null)) {
        return false
      }
      return nearest.has(x.data.pathID) || !(farther.has(x.data.pathID) || /LOD_?[1-9]\d*$/i.test(model.nodes[x.node].name))
    })
    return model
  }

  // ---------- Standing there ----------

  private async idle(bones: FigureBone[]): Promise<ClipData | null> {
    this.clip ??= this.findIdle().catch(() => null)
    const clip = await this.clip
    if (!clip) {
      return null
    }
    return onBones(clip, bones)
  }

  private async findIdle(): Promise<ClipData | null> {
    for (const [path, names] of IDLE_CLIPS) {
      const clips = await this.library.clips(path, names)
      if (clips.size) {
        return joinClips(names.flatMap((x) => clips.get(x) ?? []))
      }
    }
    return null
  }
}

interface WearableItem {
  male: string
  female: string
  name: string
  /** Not meant to be had, like what only the game's own characters wear. */
  isHidden: boolean
}

function isUnseen({ wearable }: Model, renderer: ModelRenderer) {
  return !!wearable && (!!wearable.HideInFirstPerson || (wearable.SkipInFirstPersonLegs ?? []).some((x: PPtr) => x.m_PathID === renderer.data.pathID))
}

/** Where on the body something goes. A few costumes say nothing about what they cover, only which skin they replace. */
function placeOf(covered: number, { IsBackpack, removeSkin }: any): GarmentPlace {
  if (IsBackpack) {
    return 'back'
  }
  const has = (place: keyof typeof COVERS, skin: number) => (covered ? (covered & COVERS[place]) !== 0 : (removeSkin & skin) !== 0)
  const body = has('body', Skin.Torso)
  const legs = has('legs', Skin.Legs)
  if (body && legs) {
    return 'suit'
  }
  return body ? 'body' : legs ? 'legs' : has('feet', Skin.Feet) ? 'feet' : has('hands', Skin.Hands) ? 'hands' : 'head'
}

/** The same clip with its tracks by the index of the bone they move, without those of others. */
function onBones(clip: ClipData, bones: FigureBone[]): ClipData {
  const paths: string[] = []
  const byHash = new Map<number, number>()
  bones.forEach((bone, i) => {
    paths[i] = bone.parent <= 0 ? bone.name : `${paths[bone.parent]}/${bone.name}`
    const hash = crc32(paths[i])
    if (i > 0 && !byHash.has(hash)) {
      byHash.set(hash, i)
    }
  })
  return { ...clip, tracks: clip.tracks.flatMap((x) => (byHash.has(x.path) ? [{ ...x, path: byHash.get(x.path)! }] : [])) }
}

/** What of a piece is on show, given everything else that is worn. */
function visibleRenderers(model: Model, worn: Model[]): ModelRenderer[] {
  const others = worn.filter((x) => x !== model)
  const hidden = new Set<bigint>()
  const shown = new Set<bigint>()
  if (others.some((x) => x.wearable?.IsBackpack)) {
    model.hiddenByBackpack.forEach((x) => hidden.add(x))
  }
  for (const { min, max, direction, slots } of model.conditionals) {
    const [mine, theirs] = direction === 0 ? (['occupationOver', 'occupationUnder'] as const) : (['occupationUnder', 'occupationOver'] as const)
    const isMet = others.some((x) => (model.wearable?.[mine] ?? 0) & (x.wearable?.[theirs] ?? 0) & slots)
    // Armor gets wider over clothes, and clothes get tighter under armor.
    const show = isMet === (direction === 0) ? max : min
    for (const x of [...min, ...max]) {
      ;(show.has(x) ? shown : hidden).add(x)
    }
  }
  return model.renderers.filter((x) => {
    const { gameObject, isActive } = model.nodes[x.node]
    for (let i = x.node; i !== -1; i = model.nodes[i].parent) {
      if (hidden.has(model.nodes[i].gameObject)) {
        return false
      }
    }
    return isActive || shown.has(gameObject)
  })
}

/** Collects parts on the player's skeleton, with the bones that only clothes have (capes, ears, tails). */
class FigureBuilder {
  readonly bones: FigureBone[]
  readonly parts: FigurePart[] = []
  private readonly byName = new Map<string, number>()
  private readonly added = new Map<Model, Map<number, number>>()

  constructor(player: Model) {
    this.bones = player.nodes.map((node) => ({ name: node.name, parent: node.parent, ...node.bone }))
    this.bones.forEach((bone, i) => {
      if (i > 0 && !this.byName.has(bone.name)) {
        this.byName.set(bone.name, i)
      }
    })
  }

  bonesOf(model: Model, renderer: ModelRenderer): number[] {
    const pointers: PPtr[] = renderer.isSkinned ? (renderer.data.m_Bones ?? []) : []
    if (pointers.length === 0) {
      return [this.boneOf(model, renderer.node)]
    }
    return pointers.map((x) => this.boneOf(model, model.byTransform.get(x.m_PathID) ?? 0))
  }

  private boneOf(model: Model, index: number): number {
    if (index === 0) {
      return this.byName.get(model.wearable?.followBone ?? '') ?? 0
    }
    const node = model.nodes[index]
    const own = this.byName.get(node.name)
    if (own !== undefined) {
      return own
    }
    let added = this.added.get(model)
    if (!added) {
      this.added.set(model, (added = new Map()))
    }
    let bone = added.get(index)
    if (bone === undefined) {
      const parent = this.boneOf(model, node.parent)
      bone = this.bones.length
      this.bones.push({ name: node.name, parent, ...node.bone })
      added.set(index, bone)
    }
    return bone
  }
}

/** HairDye.Apply: these properties come from the material of the hair colour, by their bit. */
const DYE_PROPERTIES = ['_Color', '_Metallic', '_Glossiness', '_Occlusion', '_DetailLayer', '_DetailBlendType', '_DetailAdditionalBlendSettings', '_DetailBlendFactor', '_DetailBlendFalloff', '_DetailColor', '_ApplyVertexColorStrength']

function dyed(own: MaterialData, dye: MaterialData | null, copied: number): MaterialData {
  if (!dye) {
    return own
  }
  const data: MaterialData = { ...own, floats: { ...own.floats }, colors: { ...own.colors } }
  DYE_PROPERTIES.forEach((name, bit) => {
    if ((copied & (1 << bit)) === 0) {
      return
    }
    if (name in dye.colors) {
      data.colors[name] = dye.colors[name]
    } else if (name in dye.floats) {
      data.floats[name] = dye.floats[name]
    }
  })
  return data
}

const lerp = (from: number, to: number, part: number) => from + (to - from) * part
