import base from "../../vitest.base.ts";
export default { ...base, test: { ...base.test, testTimeout: 30_000 } };
