/** Cats that fall, bounce off each other and pile up. Each one counts as a circle. */

export interface Body {
  id: number
  kind: number
  /** The middle of the cat, in pixels from the top left of the beach. */
  x: number
  y: number
  vx: number
  vy: number
  /** How wide the picture is, and the radius of the cat in it. */
  size: number
  radius: number
  angle: number
  spin: number
  /** Below 1 the cat is flat, right after it landed. */
  squash: number
  isHeld: boolean
}

const GRAVITY = 2300
const BOUNCE = 0.58
const STEP = 1 / 120

export interface World {
  width: number
  height: number
  onLand: (body: Body, force: number) => void
}

export function advance(bodies: Body[], seconds: number, world: World) {
  const steps = Math.min(Math.ceil(seconds / STEP), 6)
  for (let i = 0; i < steps; i++) step(bodies, Math.min(seconds / steps, STEP), world)
}

function step(bodies: Body[], dt: number, { width, height, onLand }: World) {
  for (const body of bodies) {
    body.squash += (1 - body.squash) * Math.min(1, dt * 9)
    if (body.isHeld) continue
    body.vy += GRAVITY * dt
    body.x += body.vx * dt
    body.y += body.vy * dt
    body.angle += body.spin * dt

    const { radius } = body
    if (body.x < radius || body.x > width - radius) {
      body.x = Math.min(Math.max(body.x, radius), Math.max(radius, width - radius))
      body.vx *= -BOUNCE
    }
    if (body.y > height - radius) {
      const speed = body.vy
      body.y = height - radius
      body.vy = speed > 90 ? -speed * BOUNCE : 0
      body.vx *= speed > 90 ? 0.86 : 1 - 4 * dt
      body.spin = speed > 90 ? body.vx / radius : body.spin * (1 - 6 * dt)
      // Upright again once it lies still.
      if (speed <= 90) body.angle -= Math.sin(body.angle) * dt * 5
      if (speed > 260) {
        const force = Math.min(speed / 1500, 1)
        body.squash = Math.min(body.squash, 1 - 0.42 * force)
        onLand(body, force)
      }
    }
  }

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) push(bodies[i]!, bodies[j]!)
  }
}

function push(a: Body, b: Body) {
  const reach = a.radius + b.radius
  let dx = b.x - a.x
  let dy = b.y - a.y
  if (Math.abs(dx) >= reach || Math.abs(dy) >= reach) return
  let distance = Math.hypot(dx, dy)
  if (distance >= reach) return
  if (distance < 0.01) [dx, dy, distance] = [0.01, 0, 0.01]
  dx /= distance
  dy /= distance

  // A held cat stays in the hand, so the other one moves all the way.
  const massA = a.isHeld ? 0 : 1 / a.radius ** 2
  const massB = b.isHeld ? 0 : 1 / b.radius ** 2
  const total = massA + massB
  if (!total) return
  const overlap = ((reach - distance) * 0.7) / total
  a.x -= dx * overlap * massA
  a.y -= dy * overlap * massA
  b.x += dx * overlap * massB
  b.y += dy * overlap * massB

  const closing = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy
  if (closing >= 0) return
  const impulse = (-(closing < -120 ? 1.5 : 1) * closing) / total
  a.vx -= dx * impulse * massA
  a.vy -= dy * impulse * massA
  b.vx += dx * impulse * massB
  b.vy += dy * impulse * massB
}
