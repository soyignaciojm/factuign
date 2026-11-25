module.exports = {
  apps: [
    {
      name:        'factuign',
      script:      './apps/instance/dist/main.js',
      cwd:         __dirname,
      instances:   1,
      autorestart: true,
      watch:       false,
      max_memory_restart: '512M',
      env_production: {
        NODE_ENV: 'production',
        PUPPETEER_EXECUTABLE_PATH: '/usr/bin/chromium-browser',
        PUPPETEER_SKIP_CHROMIUM_DOWNLOAD: 'true',
      },
      output:      './logs/factuign-out.log',
      error:       './logs/factuign-err.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
    {
      name:        'factuign-cp',
      script:      './apps/control-plane/dist/main.js',
      cwd:         __dirname,
      instances:   1,
      autorestart: true,
      watch:       false,
      max_memory_restart: '256M',
      env_production: {
        NODE_ENV: 'production',
      },
      output:      './logs/cp-out.log',
      error:       './logs/cp-err.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
};
