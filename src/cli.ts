#!/usr/bin/env node
import { parseArgs } from "node:util";
import pkg from "../package.json" with { type: "json" };

const { values } = parseArgs({
  options: { version: { type: "boolean", short: "v" } },
  allowPositionals: true,
});

if (values.version) {
  console.log(pkg.version);
} else {
  console.log("apphound: not implemented yet");
}
