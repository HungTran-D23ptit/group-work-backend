import * as Joi from 'joi';

export const environmentValidationSchema = Joi.object({
  ANALYTICS_DEV_MODE: Joi.boolean()
    .default(false)
    .when('NODE_ENV', { is: 'production', then: Joi.valid(false) }),
  AUTH_SERVICE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:9101'),
  AUTH_TIMEOUT_MS: Joi.number().integer().min(100).max(10000).default(3000),
  WORKSPACE_SERVICE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:3001'),
  BOARD_SERVICE_URL: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .default('http://localhost:3002'),
  INTERNAL_SERVICE_TOKEN: Joi.string()
    .trim()
    .default('ptit_groupwork_internal_token_2026'),
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(3004),
  MONGO_URI: Joi.string()
    .trim()
    .pattern(/^mongodb(?:\+srv)?:\/\/\S+$/)
    .required()
    .messages({
      'any.required': 'Thiếu biến môi trường MONGO_URI.',
      'string.empty': 'MONGO_URI không được để trống.',
      'string.pattern.base':
        'MONGO_URI phải bắt đầu bằng mongodb:// hoặc mongodb+srv:// và không chứa khoảng trắng.',
    }),
});
