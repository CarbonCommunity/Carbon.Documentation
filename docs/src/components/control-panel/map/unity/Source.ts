/** Random-access byte source — a picked File in the browser, or a file handle in Node tests. */
export interface ByteSource {
  readonly name: string
  readonly size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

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
    const buffer = await this.blob.slice(offset, offset + length).arrayBuffer()
    return new Uint8Array(buffer)
  }
}
