/**
 * Structured JSON logger.
 * Logs to stdout — Docker/log aggregation reads from stdout.
 */

import pino from 'pino';

const baseLogger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
});

export const logger = baseLogger.child({ service: 'docs-agent' });