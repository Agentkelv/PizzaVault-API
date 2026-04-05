import { Router } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken, requireAdmin, optionalAuth, requirePremium } from '../middleware/auth.js';

const router = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Get all videos
router.get('/', optionalAuth, (req, res) => {
  try {
    const { category, search, featured, is_premium, limit = 50, offset = 0, folder_id } = req.query;
    const db = getDatabase();

    let query = 'SELECT * FROM videos WHERE status = "active"';
    const params = [];

    if (category) {
      query += ' AND category = ?';
      params.push(category);
    }

    if (folder_id) {
      query += ' AND folder_id = ?';
      params.push(folder_id);
    }

    if (is_premium !== undefined) {
      query += ' AND is_premium = ?';
      params.push(is_premium === 'true' ? 1 : 0);
    }

    if (featured === 'true') {
      query += ' AND is_featured = 1';
    }

    if (search) {
      query += ' AND (title LIKE ? OR description LIKE ? OR tags LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    query += ' ORDER BY is_featured DESC, created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const videos = db.prepare(query).all(...params);

    // Add user-specific data if authenticated
    if (req.user) {
      for (const video of videos) {
        // Check if favorited
        const favorite = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND video_id = ?')
          .get(req.user.id, video.id);
        video.is_favorited = !!favorite;

        // Check if purchased
        const purchase = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?')
          .get(req.user.id, video.id);
        video.is_purchased = !!purchase;

        // Get progress
        const progress = db.prepare('SELECT progress, current_time, is_completed FROM video_progress WHERE user_id = ? AND video_id = ?')
          .get(req.user.id, video.id);
        if (progress) {
          video.user_progress = progress;
        }
      }
    }

    res.json({ success: true, data: { videos, count: videos.length } });
  } catch (error) {
    console.error('Get videos error:', error);
    res.status(500).json({ success: false, message: 'Failed to get videos' });
  }
});

// Get video library (purchased videos)
router.get('/library', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    // Get subscription videos + purchased videos
    let videos;
    
    if (req.user.subscription_status === 'active') {
      // All premium videos for active subscribers
      videos = db.prepare(`
        SELECT v.*, vp.purchased_at as acquired_at, 'subscription' as acquisition_type
        FROM videos v
        WHERE v.status = 'active' AND v.is_premium = 1
        ORDER BY v.created_at DESC
      `).all();
    } else {
      // Only individually purchased videos
      videos = db.prepare(`
        SELECT v.*, vp.purchased_at as acquired_at, 'purchase' as acquisition_type
        FROM videos v
        JOIN video_purchases vp ON v.id = vp.video_id
        WHERE v.status = 'active' AND vp.user_id = ?
        ORDER BY vp.purchased_at DESC
      `).all(req.user.id);
    }

    // Add progress
    for (const video of videos) {
      const progress = db.prepare('SELECT progress, current_time, is_completed FROM video_progress WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, video.id);
      if (progress) {
        video.user_progress = progress;
      }
    }

    res.json({ success: true, data: { videos } });
  } catch (error) {
    console.error('Get library error:', error);
    res.status(500).json({ success: false, message: 'Failed to get library' });
  }
});

// Get video by ID
router.get('/:id', optionalAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(id);

    if (!video || video.status === 'deleted') {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Check premium access
    if (video.is_premium) {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required',
          data: { isPremium: true }
        });
      }

      if (req.user.role !== 'admin' && req.user.subscription_status !== 'active') {
        // Check if user purchased this video individually
        const purchase = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?')
          .get(req.user.id, video.id);
        
        if (!purchase) {
          return res.status(403).json({
            success: false,
            message: 'Premium subscription or purchase required',
            data: { isPremium: true, videoId: id }
          });
        }
      }
    }

    // Get user data
    if (req.user) {
      const favorite = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, video.id);
      video.is_favorited = !!favorite;

      const purchase = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, video.id);
      video.is_purchased = !!purchase;

      const progress = db.prepare('SELECT progress, current_time, is_completed, watch_count FROM video_progress WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, video.id);
      if (progress) {
        video.user_progress = progress;
      }
    }

    // Increment views
    db.prepare('UPDATE videos SET views = views + 1 WHERE id = ?').run(id);

    res.json({ success: true, data: { video } });
  } catch (error) {
    console.error('Get video error:', error);
    res.status(500).json({ success: false, message: 'Failed to get video' });
  }
});

// Stream video
router.get('/stream/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(id);

    if (!video || video.status === 'deleted') {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Check access
    if (video.is_premium && req.user.role !== 'admin' && req.user.subscription_status !== 'active') {
      const purchase = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, video.id);
      
      if (!purchase) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const videoPath = path.join(__dirname, '../../uploads/videos', path.basename(video.video_url));

    if (!fs.existsSync(videoPath)) {
      return res.status(404).json({ success: false, message: 'Video file not found' });
    }

    const stat = fs.statSync(videoPath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunksize = (end - start) + 1;
      const file = fs.createReadStream(videoPath, { start, end });
      const head = {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': 'video/mp4',
      };
      res.writeHead(206, head);
      file.pipe(res);
    } else {
      const head = {
        'Content-Length': fileSize,
        'Content-Type': 'video/mp4',
      };
      res.writeHead(200, head);
      fs.createReadStream(videoPath).pipe(res);
    }
  } catch (error) {
    console.error('Stream error:', error);
    res.status(500).json({ success: false, message: 'Failed to stream video' });
  }
});

// Download video
router.get('/download/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(id);

    if (!video || video.status === 'deleted') {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Check access
    if (video.is_premium && req.user.role !== 'admin' && req.user.subscription_status !== 'active') {
      const purchase = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?')
        .get(req.user.id, video.id);
      
      if (!purchase) {
        return res.status(403).json({ success: false, message: 'Access denied' });
      }
    }

    const videoPath = path.join(__dirname, '../../uploads/videos', path.basename(video.video_url));

    if (!fs.existsSync(videoPath)) {
      return res.status(404).json({ success: false, message: 'Video file not found' });
    }

    // Increment downloads
    db.prepare('UPDATE videos SET downloads = downloads + 1 WHERE id = ?').run(id);

    res.setHeader('Content-Disposition', `attachment; filename="${video.title}.mp4"`);
    res.setHeader('Content-Type', 'video/mp4');
    fs.createReadStream(videoPath).pipe(res);
  } catch (error) {
    console.error('Download error:', error);
    res.status(500).json({ success: false, message: 'Failed to download video' });
  }
});

// Purchase video with gift card
router.post('/purchase/giftcard', authenticateToken, (req, res) => {
  try {
    const { video_id, gift_card_code } = req.body;
    const db = getDatabase();

    // Verify video exists
    const video = db.prepare('SELECT * FROM videos WHERE id = ? AND status = "active"').get(video_id);
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Check if already purchased
    const existing = db.prepare('SELECT id FROM video_purchases WHERE user_id = ? AND video_id = ?').get(req.user.id, video_id);
    if (existing) {
      return res.status(409).json({ success: false, message: 'Video already purchased' });
    }

    // Verify gift card
    const giftCard = db.prepare('SELECT * FROM gift_cards WHERE code = ? AND status = "available"').get(gift_card_code);
    if (!giftCard) {
      return res.status(404).json({ success: false, message: 'Invalid or already used gift card' });
    }

    if (giftCard.amount < video.price) {
      return res.status(400).json({ success: false, message: 'Gift card balance insufficient' });
    }

    // Mark gift card as used
    db.prepare('UPDATE gift_cards SET status = "used", assigned_user_id = ?, assigned_at = ? WHERE id = ?')
      .run(req.user.id, new Date().toISOString(), giftCard.id);

    // Create purchase record
    db.prepare(`
      INSERT INTO video_purchases (id, user_id, video_id, payment_method, amount, currency)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), req.user.id, video_id, 'gift_card', video.price, 'USD');

    // Create notification
    db.prepare(`
      INSERT INTO notifications (id, user_id, type, title, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(uuidv4(), req.user.id, 'purchase', 'Purchase Successful', `You purchased "${video.title}"`);

    res.json({ success: true, message: 'Video purchased successfully' });
  } catch (error) {
    console.error('Purchase error:', error);
    res.status(500).json({ success: false, message: 'Failed to purchase video' });
  }
});

// Get categories
router.get('/meta/categories', (req, res) => {
  try {
    const db = getDatabase();
    const categories = db.prepare(`
      SELECT category as name, COUNT(*) as count 
      FROM videos 
      WHERE status = 'active' AND category IS NOT NULL
      GROUP BY category 
      ORDER BY count DESC
    `).all();

    res.json({ success: true, data: { categories } });
  } catch (error) {
    console.error('Get categories error:', error);
    res.status(500).json({ success: false, message: 'Failed to get categories' });
  }
});

// Get featured videos
router.get('/featured/list', (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const db = getDatabase();

    const videos = db.prepare(`
      SELECT * FROM videos 
      WHERE is_featured = 1 AND status = 'active'
      ORDER BY created_at DESC 
      LIMIT ?
    `).all(parseInt(limit));

    res.json({ success: true, data: { videos } });
  } catch (error) {
    console.error('Get featured error:', error);
    res.status(500).json({ success: false, message: 'Failed to get featured videos' });
  }
});

export default router;
