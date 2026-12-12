const fs = require('node:fs');
const path = require('node:path');

const packaged = path.join(__dirname, 'shared-ai');
const source = fs.existsSync(path.join(packaged, 'ai-interaction.js'))
  ? packaged : path.join(__dirname, '../../pets/yunduo/src');

module.exports = {
  ...require(path.join(source, 'ai-interaction.js')),
  ...require(path.join(source, 'model-settings.js')),
  ...require(path.join(source, 'chat-attachments.js')),
  ...require(path.join(source, 'schedule-service.js')),
  ...require(path.join(source, 'office-harness.js')),
  preferences: require(path.join(source, 'preferences.js')),
  updater: require(path.join(source, 'updater.js')),
};
