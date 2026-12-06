// mahgen ships types its package.json "exports" does not expose; the part we use.
declare module 'mahgen' {
  export const Mahgen: {
    render(seq: string, river: boolean): Promise<string>
  }
}
