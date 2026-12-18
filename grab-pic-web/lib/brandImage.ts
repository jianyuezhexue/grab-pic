import { readFileSync } from "node:fs";
import { join } from "node:path";

export const logoSrc = "data:image/svg+xml;base64," +
	readFileSync(join(process.cwd(), "public/shiying.svg")).toString("base64");
