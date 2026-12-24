import { defineConfig } from "@anthonypena/tsup-config";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    devtool: "src/devtool.ts",
  },
});
