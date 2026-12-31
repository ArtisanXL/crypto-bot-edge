import { MemoryAccountStore } from "../src/index.ts";
import { describeAccountStore } from "./account-store-contract.ts";

describeAccountStore("memory", async () => {
	const store = new MemoryAccountStore();
	return {
		access: async (task) => task(store),
		readEvents: async () => store.events,
	};
});
