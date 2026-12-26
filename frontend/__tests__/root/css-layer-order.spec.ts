import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ViteMinifyPlugin } from "vite-plugin-minify";

/**
 * Regression guard: `vite-plugin-minify` runs `clean-css` on inline `<style>`
 * blocks by default (`minifyCSS: true`), which strips bare `@layer <name>;`
 * statements from `src/index.html` (leaving `<style></style>`). Without that
 * top-level layer order, `index.scss` (`@layer custom-styles`) loads before
 * Tailwind's `@layer base` preflight (`* { margin: 0 }`), wiping `.word`
 * margins so spaces disappear between words in typing challenges.
 */
describe("CSS cascade layer order in production HTML", () => {
  it("disables inline CSS minification in vite.config.ts so @layer order survives", async () => {
    const viteConfigSrc = fs.readFileSync(
      path.resolve(__dirname, "../../vite.config.ts"),
      "utf8",
    );
    const hasMinifyCssFalse =
      /ViteMinifyPlugin\(\s*\{[^}]*minifyCSS\s*:\s*false/s.test(viteConfigSrc);
    expect(
      hasMinifyCssFalse,
      "ViteMinifyPlugin must set minifyCSS: false so clean-css does not strip @layer declarations from index.html",
    ).toBe(true);

    const plugin = ViteMinifyPlugin({ minifyCSS: false });
    const transform = plugin.transformIndexHtml;
    const handler =
      typeof transform === "function" ? transform : transform?.handler;
    if (typeof handler !== "function") {
      throw new Error("Expected transformIndexHtml handler");
    }

    const indexHtml = fs.readFileSync(
      path.resolve(__dirname, "../../src/index.html"),
      "utf8",
    );
    const output = (await handler.call({} as never, indexHtml, {
      path: "/index.html",
      filename: "index.html",
    })) as string;

    const baseIdx = output.indexOf("@layer base");
    const customIdx = output.indexOf("@layer custom-styles");
    const hiddenIdx = output.indexOf("@layer hidden");
    const utilitiesIdx = output.indexOf("@layer utilities");

    expect(baseIdx).toBeGreaterThan(-1);
    expect(customIdx).toBeGreaterThan(baseIdx);
    expect(hiddenIdx).toBeGreaterThan(customIdx);
    expect(utilitiesIdx).toBeGreaterThan(hiddenIdx);
  });

  it("declares layer order at the top of index.scss before custom-styles", () => {
    const indexScss = fs.readFileSync(
      path.resolve(__dirname, "../../src/styles/index.scss"),
      "utf8",
    );
    const orderMatch = /@layer\s+([^;{]+);/.exec(indexScss);
    expect(
      orderMatch,
      "Expected top-level @layer order statement in index.scss",
    ).not.toBeNull();
    const layers = (orderMatch?.[1] ?? "").split(",").map((s) => s.trim());
    expect(layers.indexOf("base")).toBeGreaterThan(-1);
    expect(layers.indexOf("custom-styles")).toBeGreaterThan(
      layers.indexOf("base"),
    );
    expect(layers.indexOf("hidden")).toBeGreaterThan(
      layers.indexOf("custom-styles"),
    );
    expect(layers.indexOf("utilities")).toBeGreaterThan(
      layers.indexOf("hidden"),
    );
  });
});
