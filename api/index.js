import express from 'express';
import cors from 'cors';
import { config } from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

import { initDatabase, closeDatabase } from './config/database.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

// Import all route modules
import authRoutes from './routes/auth.js';
import videoRoutes from './routes/videos.js';
import commentRoutes from './routes/comments.js';
import favoriteRoutes from './routes/favorites.js';
import folderRoutes from './routes/folders.js';
import userRoutes from './routes/users.js';
import paymentRoutes from './routes/payments.js';
import giftcardRoutes from './routes/giftcards.js';
import subscriptionRoutes from './routes/subscriptions.js';
import analyticsRoutes from './routes/analytics.js';
import referralRoutes from './routes/referrals.js';
import notificationRoutes from './routes/notifications.js';
import suggestionRoutes from './routes/suggestions.js';
import adminRoutes from './routes/admin/index.js';
import featuresRoutes from './routes/features/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables
config();

const app = express();
const PORT = process.env.PORT || 5000;

// CORS configuration
const allowedOrigins = [
  'https://pizzavault.store',
  'https://app.pizzavault.store',
  'https://admin.pizzavault.store',
  'https://api.pizzavault.store',
  'http://localhost:8000',
  'http://localhost:8888',
  'http://localhost:8887',
  'http://localhost:3000',
  'http://localhost:5000',
  'http://127.0.0.1:8000',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5000'
];

app.use(cors({
  origin: function(origin, callback) {
    if (!origin || allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      console.log('CORS blocked origin:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Request logging
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
  next();
});

// Create required directories
const dirs = [
  path.join(__dirname, '../data'),
  path.join(__dirname, '../uploads/videos'),
  path.join(__dirname, '../uploads/thumbnails'),
  path.join(__dirname, '../uploads/previews'),
  path.join(__dirname, '../uploads/proofs'),
  path.join(__dirname, '../logs')
];

for (const dir of dirs) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Initialize database
initDatabase();

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: 'PizzaVault API is running',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    version: '2.0.0'
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/videos', videoRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/features/favorites', favoriteRoutes);
app.use('/api/folders', folderRoutes);
app.use('/api/users', userRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/giftcards', giftcardRoutes);
app.use('/api/giftcards-automated', giftcardRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/referrals', referralRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/suggestions', suggestionRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/features', featuresRoutes);

// Static file serving
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Error handling
app.use(notFound);
app.use(errorHandler);

// Start server
const server = app.listen(PORT, () => {
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║           PizzaVault API Server v2.0.0                 ║');
  console.log('╠════════════════════════════════════════════════════════╣');
  console.log(`║  Port:     ${PORT.toString().padEnd(43)}║`);
  console.log(`║  Health:   http://localhost:${PORT}/api/health${' '.repeat(PORT.toString().length === 4 ? 10 : 9)}║`);
  console.log('║  Status:   ✅ Running                                 ║');
  console.log('╚════════════════════════════════════════════════════════╝');
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received. Shutting down gracefully...');
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT received. Shutting down gracefully...');
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
});

export default app;
