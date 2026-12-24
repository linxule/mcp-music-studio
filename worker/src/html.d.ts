declare module "*.html" {
  const content: string;
  export default content;
}

declare module "*.txt" {
  const text: string;
  export default text;
}

declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}
