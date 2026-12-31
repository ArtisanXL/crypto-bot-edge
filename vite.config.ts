import workersLint from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

export default defineConfig({
	fmt: {
		useTabs: true,
		ignorePatterns: ["docs/**", "*.md", "pnpm-lock.yaml", "apps/backtest/fixtures/**"],
	},
	lint: {
		extends: [workersLint],
		env: workersLint.env,
		ignorePatterns: workersLint.ignorePatterns,
		options: { typeAware: true, typeCheck: true },
		overrides: [
			{
				files: ["**/cloudflare.config.ts"],
				rules: { "import/no-namespace": "off" },
			},
			{
				files: ["apps/bot/src/sql-stores.ts"],
				rules: { "typescript/no-unsafe-type-assertion": "off" },
			},
			{
				files: ["apps/*/src/**"],
				rules: { "no-console": ["error", { allow: ["log", "warn", "error"] }] },
			},
		],
	},
});
