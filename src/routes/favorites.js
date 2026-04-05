import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

// Get user's favorites
router.get('/', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const favorites = db.prepare(`
      SELECT v.*, f.created_at as favorited_at
      FROM videos v
      JOIN favorites f ON v.id = f.video_id
      WHERE f.user_id = ? AND v.status = 'active'
      ORDER BY f.created_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: { favorites } });
  } catch (error) {
    console.error('Get favorites error:', error);
    res.status(500).json({ success: false, message: 'Failed to get favorites' });
  }
});

// Add to favorites
router.post('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    // Check video exists
    const video = db.prepare('SELECT id FROM videos WHERE id = ? AND status = "active"').get(id);
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Check if already favorited
    const existing = db.prepare('SELECT id FROM favorites WHERE user_id = ? AND video_id = ?').get(req.user.id, id);
    if (existing) {
      return res.status(409).json({ success: false, message: 'Already in favorites' });
    }

    db.prepare('INSERT INTO favorites (id, user_id, video_id) VALUES (?, ?, ?)')
      .run(uuidv4(), req.user.id, id);

    res.json({ success: true, message: 'Added to favorites' });
  } catch (error) {
    console.error('Add favorite error:', error);
    res.status(500).json({ success: false, message: 'Failed to add favorite' });
  }
});

// Remove from favorites
router.delete('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    db.prepare('DELETE FROM favorites WHERE user_id = ? AND video_id = ?').run(req.user.id, id);

    res.json({ success: true, message: 'Removed from favorites' });
  } catch (error) {
    console.error('Remove favorite error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove favorite' });
  }
});

export default router;
