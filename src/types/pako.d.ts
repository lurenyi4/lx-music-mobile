declare module 'pako' {
  export function inflate(data: Uint8Array | ArrayBuffer): Uint8Array
  export function deflateRaw(data: Uint8Array | ArrayBuffer | string): Uint8Array
}
