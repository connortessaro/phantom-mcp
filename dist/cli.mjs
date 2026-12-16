// docs: The phantom-mcp command: starts the stdio MCP server and prints a refused sign-in to stderr only
import { CliError } from "./core/errors.mjs";
import { servePhantomMcp } from "./serve.mjs";
try {
    await servePhantomMcp();
}
catch (error) {
    if (error instanceof CliError) {
        console.error(`phantom-mcp: ${error.message}`);
        process.exit(error.exitCode);
    }
    throw error;
}
