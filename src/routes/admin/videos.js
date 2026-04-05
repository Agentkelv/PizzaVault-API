import { Router } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../../config/database.js';
import { authenticateToken, requireAdmin } from '../../middleware/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = Router();

// Get all videos (admin)
router.get('/', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { page = 1, limit = 50, status } = req.query;
    const db = getDatabase();

    let query = 'SELECT * FROM videos';
    const params = [];

    if (status) {
      query += ' WHERE status = ?';
      params.push(status);
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), (parseInt(page) - 1) * parseInt(limit));

    const videos = db.prepare(query).all(...params);
    const total = db.prepare('SELECT COUNT(*) as count FROM videos').get().count;

    res.json({ success: true, data: { videos, total, page: parseInt(page) } });
  } catch (error) {
    console.error('Get videos error:', error);
    res.status(500).json({ success: false, message: 'Failed to get videos' });
  }
});

// Video analytics
router.get('/analytics', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { page = 1, limit = 50, search, folderId } = req.query;
    const db = getDatabase();

    let query = `
      SELECT v.*, 
        COUNT(DISTINCT vp.user_id) as unique_viewers,
        COUNT(DISTINCT fp.user_id) as purchases
      FROM videos v
      LEFT JOIN video_progress vp ON v.id = vp.video_id
      LEFT JOIN video_purchases fp ON v.id = fp.video_id
      WHERE 1=1
    `;
    const params = [];

    if (search) {
      query += ' AND (v.title LIKE ? OR v.description LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    if (folderId) {
      query += ' AND v.folder_id = ?';
      params.push(folderId);
    }

    query += ' GROUP BY v.id ORDER BY v.views DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), (parseInt(page) - 1) * parseInt(limit));

    const videos = db.prepare(query).all(...params);

    res.json({ success: true, data: { videos } });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ success: false, message: 'Failed to get analytics' });
  }
});

// Create video
router.post('/', authenticateToken, requireAdmin, (req, res) => {
  try {
    const {
      title, description, category, video_url, thumbnail_url, preview_url,
      duration, file_size, resolution, is_premium, is_featured, price, folder_id
    } = req.body;

    if (!title || !video_url) {
      return res.status(400).json({ success: false, message: 'Title and video URL required' });
    }

    const db = getDatabase();
    const videoId = uuidv4();

    db.prepare(`
      INSERT INTO videos (
        id, title, description, category, video_url, thumbnail_url, preview_url,
        duration, file_size, resolution, is_premium, is_featured, price, folder_id, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      videoId, title, description || '', category || '', video_url, thumbnail_url || '',
      preview_url || '', duration || 0, file_size || 0, resolution || '',
      is_premium ? 1 : 0, is_featured ? 1 : 0, price || 0, folder_id || null, req.user.id
    );

    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(videoId);

    res.status(201).json({ success: true, data: { video } });
  } catch (error) {
    console.error('Create video error:', error);
    res.status(500).json({ success: false, message: 'Failed to create video' });
  }
});

// Update video
router.put('/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    const db = getDatabase();

    const allowedFields = [
      'title', 'description', 'category', 'video_url', 'thumbnail_url', 'preview_url',
      'duration', 'file_size', 'resolution', 'is_premium', 'is_featured', 'price', 'folder_id', 'status'
    ];

    const fields = [];
    const values = [];

    for (const [key, value] of Object.entries(updates)) {
      if (allowedFields.includes(key)) {
        fields.push(`${key} = ?`);
        values.push(typeof value === 'boolean' ? (value ? 1 : 0) : value);
      }
    }

    if (fields.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid fields to update' });
    }

    values.push(new Date().toISOString(), id);

    db.prepare(`UPDATE videos SET ${fields.join(', ')}, updated_at = ? WHERE id = ?`).run(...values);

    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(id);
    res.json({ success: true, data: { video } });
  } catch (error) {
    console.error('Update video error:', error);
    res.status(500).json({ success: false, message: 'Failed to update video' });
  }
});

// Delete video (soft delete)
router.delete('/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    db.prepare('UPDATE videos SET status = "deleted", updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);

    res.json({ success: true, message: 'Video deleted' });
  } catch (error) {
    console.error('Delete video error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete video' });
  }
});

// Bulk delete videos
router.post('/bulk-delete', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { ids } = req.body;
    const db = getDatabase();

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'IDs array required' });
    }

    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`UPDATE videos SET status = "deleted" WHERE id IN (${placeholders})`).run(...ids);

    res.json({ success: true, message: `${ids.length} videos deleted` });
  } catch (error) {
    console.error('Bulk delete error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete videos' });
  }
});

// Bulk update videos
router.post('/bulk-update', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { ids, data } = req.body;
    const db = getDatabase();

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'IDs array required' });
    }

    const allowedFields = ['category', 'is_premium', 'is_featured', 'status', 'folder_id'];
    const fields = [];
    const values = [];

    for (const [key, value] of Object.entries(data)) {
      if (allowedFields.includes(key)) {
        fields.push(`${key} = ?`);
        values.push(typeof value === 'boolean' ? (value ? 1 : 0) : value);
      }
    }

    if (fields.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid fields to update' });
    }

    values.push(new Date().toISOString());
    values.push(...ids);

    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`UPDATE videos SET ${fields.join(', ')}, updated_at = ? WHERE id IN (${placeholders})`).run(...values);

    res.json({ success: true, message: `${ids.length} videos updated` });
  } catch (error) {
    console.error('Bulk update error:', error);
    res.status(500).json({ success: false, message: 'Failed to update videos' });
  }
});

// File upload endpoints (placeholders - would use multer)
router.post('/upload', authenticateToken, requireAdmin, (req, res) => {
  res.json({ success: true, message: 'Upload endpoint - implement with multer' });
});

router.post('/upload-multi', authenticateToken, requireAdmin, (req, res) => {
  res.json({ success: true, message: 'Multi upload endpoint - implement with multer' });
});

export default router;
