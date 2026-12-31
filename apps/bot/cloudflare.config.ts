import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

const ALLOWED_MODES = new Set(["development", "test", "paper"]);

export default defineConfig(({ mode }) => {
	if (mode !== undefined && !ALLOWED_MODES.has(mode)) {
		throw new Error(`Mode "${mode}" is not supported. Use --mode paper.`);
	}
	return {
		worker: {
			name: "crypto-bot-edge-paper",
			compatibilityDate: "2026-12-17",
			entrypoint,
			observability: {
				enabled: true,
				logs: { enabled: true },
				traces: { enabled: true, headSamplingRate: 0.05 },
			},
			env: { API_TOKEN: bindings.secret() },
			exports: { TradingAccount: exports.durableObject({ storage: "sqlite" }) },
			triggers: [triggers.scheduled({ schedule: "*/15 * * * *" })],
		},
	};
});
