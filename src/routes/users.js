import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

// Get user profile
router.get('/me', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    // Get stats
    const stats = {
      favorites: db.prepare('SELECT COUNT(*) as count FROM favorites WHERE user_id = ?').get(req.user.id).count,
      watch_time: db.prepare('SELECT SUM(current_time) as total FROM video_progress WHERE user_id = ?').get(req.user.id).total || 0,
      videos_watched: db.prepare('SELECT COUNT(DISTINCT video_id) as count FROM video_progress WHERE user_id = ?').get(req.user.id).count
    };

    res.json({
      success: true,
      data: {
        user: req.user,
        stats
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to get profile' });
  }
});

// Update profile
router.patch('/me', authenticateToken, (req, res) => {
  try {
    const { name, avatar } = req.body;
    const db = getDatabase();

    db.prepare('UPDATE users SET name = COALESCE(?, name), avatar = COALESCE(?, avatar), updated_at = ? WHERE id = ?')
      .run(name, avatar, new Date().toISOString(), req.user.id);

    res.json({ success: true, message: 'Profile updated' });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
});

// Get user progress for all videos
router.get('/progress', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const progress = db.prepare(`
      SELECT vp.*, v.title, v.thumbnail_url, v.category, v.is_premium
      FROM video_progress vp
      JOIN videos v ON vp.video_id = v.id
      WHERE vp.user_id = ?
      ORDER BY vp.updated_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: { progress } });
  } catch (error) {
    console.error('Get progress error:', error);
    res.status(500).json({ success: false, message: 'Failed to get progress' });
  }
});

// Update video progress
router.post('/progress', authenticateToken, (req, res) => {
  try {
    const { video_id, current_time, duration, progress, is_completed } = req.body;
    
    if (!video_id) {
      return res.status(400).json({ success: false, message: 'Video ID required' });
    }

    const db = getDatabase();
    
    const existing = db.prepare('SELECT id FROM video_progress WHERE user_id = ? AND video_id = ?').get(req.user.id, video_id);

    if (existing) {
      db.prepare(`
        UPDATE video_progress 
        SET current_time = ?, duration = ?, progress = ?, is_completed = ?, 
            watch_count = CASE WHEN ? = 1 THEN watch_count + 1 ELSE watch_count END,
            last_watched_at = ?, updated_at = ?
        WHERE user_id = ? AND video_id = ?
      `).run(
        current_time || 0, duration || 0, progress || 0, is_completed ? 1 : 0, is_completed ? 1 : 0,
        new Date().toISOString(), new Date().toISOString(), req.user.id, video_id
      );
    } else {
      db.prepare(`
        INSERT INTO video_progress (id, user_id, video_id, current_time, duration, progress, is_completed, last_watched_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(), req.user.id, video_id, current_time || 0, duration || 0, progress || 0, is_completed ? 1 : 0, new Date().toISOString()
      );
    }

    res.json({ success: true, message: 'Progress updated' });
  } catch (error) {
    console.error('Update progress error:', error);
    res.status(500).json({ success: false, message: 'Failed to update progress' });
  }
});

// Get continue watching list
router.get('/continue-watching', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const videos = db.prepare(`
      SELECT v.*, vp.progress, vp.current_time, vp.last_watched_at
      FROM video_progress vp
      JOIN videos v ON vp.video_id = v.id
      WHERE vp.user_id = ? AND vp.is_completed = 0 AND vp.progress > 0
      ORDER BY vp.last_watched_at DESC
      LIMIT 20
    `).all(req.user.id);

    res.json({ success: true, data: { videos } });
  } catch (error) {
    console.error('Get continue watching error:', error);
    res.status(500).json({ success: false, message: 'Failed to get continue watching' });
  }
});

export default router;
