#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { history } from "./history.mjs";
import { createLocalServer } from "./local.mjs";
if (process.argv[2] === '--export-history') {
    const limit = Number(process.argv[3] ?? 5);
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
        throw Error('Choose 1 to 500 requests.');
    const result = history(limit);
    if ('error' in result) {
        console.error(result.error);
        process.exitCode = 1;
    }
    else {
        console.log(JSON.stringify({ records: result.records }));
    }
}
else {
    serveStdio(createLocalServer);
}
