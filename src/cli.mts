#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createPhantomInfoServer } from './server.mts';
import { readTopics } from './topics.mts';

const topics = readTopics();
serveStdio(() => createPhantomInfoServer(topics));
