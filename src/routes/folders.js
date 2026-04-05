import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';

const router = Router();

// Get user's folders
router.get('/', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const folders = db.prepare(`
      SELECT f.*, COUNT(fv.video_id) as video_count
      FROM folders f
      LEFT JOIN folder_videos fv ON f.id = fv.folder_id
      WHERE f.user_id = ?
      GROUP BY f.id
      ORDER BY f.is_default DESC, f.sort_order, f.created_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: { folders } });
  } catch (error) {
    console.error('Get folders error:', error);
    res.status(500).json({ success: false, message: 'Failed to get folders' });
  }
});

// Get public folders (for browsing)
router.get('/public', (req, res) => {
  try {
    const db = getDatabase();
    
    const folders = db.prepare(`
      SELECT f.*, u.name as creator_name, COUNT(fv.video_id) as video_count
      FROM folders f
      JOIN users u ON f.user_id = u.id
      LEFT JOIN folder_videos fv ON f.id = fv.folder_id
      WHERE f.is_public = 1
      GROUP BY f.id
      ORDER BY f.created_at DESC
      LIMIT 50
    `).all();

    res.json({ success: true, data: { folders } });
  } catch (error) {
    console.error('Get public folders error:', error);
    res.status(500).json({ success: false, message: 'Failed to get folders' });
  }
});

// Create folder
router.post('/', authenticateToken, (req, res) => {
  try {
    const { name, description, is_public } = req.body;
    
    if (!name) {
      return res.status(400).json({ success: false, message: 'Folder name required' });
    }

    const db = getDatabase();
    const folderId = uuidv4();

    db.prepare(`
      INSERT INTO folders (id, user_id, name, description, is_public)
      VALUES (?, ?, ?, ?, ?)
    `).run(folderId, req.user.id, name, description || '', is_public ? 1 : 0);

    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(folderId);

    res.status(201).json({ success: true, data: { folder } });
  } catch (error) {
    console.error('Create folder error:', error);
    res.status(500).json({ success: false, message: 'Failed to create folder' });
  }
});

// Update folder
router.put('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, is_public } = req.body;
    const db = getDatabase();

    const folder = db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!folder) {
      return res.status(404).json({ success: false, message: 'Folder not found' });
    }

    db.prepare(`
      UPDATE folders SET name = ?, description = ?, is_public = ?, updated_at = ?
      WHERE id = ?
    `).run(name || folder.name, description || folder.description, is_public !== undefined ? (is_public ? 1 : 0) : folder.is_public, new Date().toISOString(), id);

    res.json({ success: true, message: 'Folder updated' });
  } catch (error) {
    console.error('Update folder error:', error);
    res.status(500).json({ success: false, message: 'Failed to update folder' });
  }
});

// Delete folder
router.delete('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const folder = db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!folder) {
      return res.status(404).json({ success: false, message: 'Folder not found' });
    }

    db.prepare('DELETE FROM folders WHERE id = ?').run(id);

    res.json({ success: true, message: 'Folder deleted' });
  } catch (error) {
    console.error('Delete folder error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete folder' });
  }
});

// Get folder videos
router.get('/:id/videos', optionalAuth, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const folder = db.prepare('SELECT * FROM folders WHERE id = ?').get(id);
    if (!folder) {
      return res.status(404).json({ success: false, message: 'Folder not found' });
    }

    // Check access for private folders
    if (!folder.is_public && (!req.user || folder.user_id !== req.user.id)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const videos = db.prepare(`
      SELECT v.*
      FROM videos v
      JOIN folder_videos fv ON v.id = fv.video_id
      WHERE fv.folder_id = ? AND v.status = 'active'
      ORDER BY fv.sort_order, fv.added_at DESC
    `).all(id);

    res.json({ success: true, data: { folder, videos } });
  } catch (error) {
    console.error('Get folder videos error:', error);
    res.status(500).json({ success: false, message: 'Failed to get folder videos' });
  }
});

// Add video to folder
router.post('/:id/videos', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const { video_id } = req.body;
    const db = getDatabase();

    const folder = db.prepare('SELECT * FROM folders WHERE id = ? AND user_id = ?').get(id, req.user.id);
    if (!folder) {
      return res.status(404).json({ success: false, message: 'Folder not found' });
    }

    db.prepare(`
      INSERT OR IGNORE INTO folder_videos (id, folder_id, video_id)
      VALUES (?, ?, ?)
    `).run(uuidv4(), id, video_id);

    res.json({ success: true, message: 'Video added to folder' });
  } catch (error) {
    console.error('Add to folder error:', error);
    res.status(500).json({ success: false, message: 'Failed to add video' });
  }
});

// Remove video from folder
router.delete('/:id/videos/:videoId', authenticateToken, (req, res) => {
  try {
    const { id, videoId } = req.params;
    const db = getDatabase();

    db.prepare('DELETE FROM folder_videos WHERE folder_id = ? AND video_id = ?').run(id, videoId);

    res.json({ success: true, message: 'Video removed from folder' });
  } catch (error) {
    console.error('Remove from folder error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove video' });
  }
});

// Upload folder thumbnail
router.post('/:id/thumbnail', authenticateToken, (req, res) => {
  // Would handle file upload with multer
  res.json({ success: true, message: 'Thumbnail upload placeholder' });
});

// Delete folder thumbnail
router.delete('/:id/thumbnail', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    db.prepare('UPDATE folders SET thumbnail_url = NULL WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);

    res.json({ success: true, message: 'Thumbnail removed' });
  } catch (error) {
    console.error('Delete thumbnail error:', error);
    res.status(500).json({ success: false, message: 'Failed to remove thumbnail' });
  }
});

export default router;
