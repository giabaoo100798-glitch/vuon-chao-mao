declare module 'virtual:sherpa' {
  const make: (require: (m: string) => unknown, process: unknown, file: string, dir: string) => { glue: (m: object) => unknown; asr: any; tts: any }
  export default make
}
