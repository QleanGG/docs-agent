/**
 * Slack Bolt app setup with Socket Mode.
 */

import { App } from '@slack/bolt';
import { config } from '../../config/index.js';
import { logger } from '../../shared/logger.js';
import { handleAskCommand, handleReaction, handleFeedback } from './handlers.js';

let app: App;

export function getApp(): App {
  if (!app) {
    app = new App({
      token: config.SLACK_BOT_TOKEN,
      socketMode: true,
      appToken: config.SLACK_APP_TOKEN,
    });

    // Register shortcuts and listeners
    app.command('/ask', handleAskCommand);

    // Reaction to a message (thumbs up = positive feedback)
    app.action('thumbs_up', handleReaction);
    app.action('thumbs_down', handleReaction);

    // Feedback command
    app.command('/feedback', handleFeedback);

    logger.info('Slack Bolt app initialized (Socket Mode)');
  }

  return app;
}

export async function startSlackApp(): Promise<void> {
  const slackApp = getApp();
  await slackApp.start();
  logger.info('Slack Bolt app started');
}