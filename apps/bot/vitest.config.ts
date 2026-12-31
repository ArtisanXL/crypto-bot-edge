import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest({
			config: true,
			miniflare: { bindings: { API_TOKEN: "test-token-test-token-test-token-test" } },
		}),
	],
});
