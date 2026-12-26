/** Random-access byte source: a picked File in the browser, or a file handle in Node tests. */
export interface ByteSource {
  readonly name: string
  readonly size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

/** How many reads went wrong, for whoever wants to know if what was put together from them is whole. */
export const failedReads = { count: 0 }

/** Wraps a Blob/File: slices are read lazily, so multi-GB bundles never load whole. */
export class BlobSource implements ByteSource {
  readonly name: string
  readonly size: number
  private readonly blob: Blob

  constructor(name: string, blob: Blob) {
    this.name = name
    this.blob = blob
    this.size = blob.size
  }

  async read(offset: number, length: number): Promise<Uint8Array> {
    try {
      return new Uint8Array(await this.blob.slice(offset, offset + length).arrayBuffer())
    } catch (ex) {
      failedReads.count++
      throw ex
    }
  }
}
