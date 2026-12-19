import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allows an isolated QA server/build alongside the developer's running instance.
  distDir: process.env.LECTA_DIST_DIR || ".next",
  // keep the MCP SDK on the server side untouched by bundling quirks.
  serverExternalPackages: ["@modelcontextprotocol/client", "@modelcontextprotocol/server", "@huggingface/transformers", "onnxruntime-node", "heic-decode", "libheif-js"],
  poweredByHeader: false,
  // self-contained server for the Docker image only, so local `npm start` keeps working (see Dockerfile)
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
};
export default nextConfig;
