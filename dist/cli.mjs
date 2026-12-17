#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createPhantomInfoServer } from "./server.mjs";
import { readTopics } from "./topics.mjs";
const topics = readTopics();
serveStdio(() => createPhantomInfoServer(topics));
