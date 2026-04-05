import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';

const router = Router();

// Get suggestions
router.get('/', (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const db = getDatabase();

    const suggestions = db.prepare(`
      SELECT s.*, u.name as user_name
      FROM suggestions s
      JOIN users u ON s.user_id = u.id
      WHERE s.status = 'approved' OR s.status = 'pending'
      ORDER BY s.created_at DESC
      LIMIT ?
    `).all(parseInt(limit));

    res.json({ success: true, data: { suggestions } });
  } catch (error) {
    console.error('Get suggestions error:', error);
    res.status(500).json({ success: false, message: 'Failed to get suggestions' });
  }
});

// Get suggestion stats
router.get('/stats', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();

    const stats = {
      total: db.prepare('SELECT COUNT(*) as count FROM suggestions').get().count,
      pending: db.prepare('SELECT COUNT(*) as count FROM suggestions WHERE status = "pending"').get().count,
      approved: db.prepare('SELECT COUNT(*) as count FROM suggestions WHERE status = "approved"').get().count,
      rejected: db.prepare('SELECT COUNT(*) as count FROM suggestions WHERE status = "rejected"').get().count
    };

    res.json({ success: true, data: { stats } });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ success: false, message: 'Failed to get stats' });
  }
});

// Create suggestion
router.post('/', authenticateToken, (req, res) => {
  try {
    const { title, description, category } = req.body;
    const db = getDatabase();

    if (!title) {
      return res.status(400).json({ success: false, message: 'Title required' });
    }

    const suggestionId = uuidv4();
    db.prepare(`
      INSERT INTO suggestions (id, user_id, title, description, category)
      VALUES (?, ?, ?, ?, ?)
    `).run(suggestionId, req.user.id, title, description || '', category || '');

    res.status(201).json({ success: true, message: 'Suggestion submitted' });
  } catch (error) {
    console.error('Create suggestion error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit suggestion' });
  }
});

// Update suggestion (admin only)
router.put('/:id', authenticateToken, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { status, admin_notes } = req.body;
    const db = getDatabase();

    db.prepare('UPDATE suggestions SET status = ?, admin_notes = ?, updated_at = ? WHERE id = ?')
      .run(status, admin_notes || '', new Date().toISOString(), id);

    res.json({ success: true, message: 'Suggestion updated' });
  } catch (error) {
    console.error('Update suggestion error:', error);
    res.status(500).json({ success: false, message: 'Failed to update suggestion' });
  }
});

// Delete suggestion
router.delete('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    // User can only delete their own suggestions
    const suggestion = db.prepare('SELECT user_id FROM suggestions WHERE id = ?').get(id);
    if (!suggestion) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }

    if (suggestion.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    db.prepare('DELETE FROM suggestions WHERE id = ?').run(id);

    res.json({ success: true, message: 'Suggestion deleted' });
  } catch (error) {
    console.error('Delete suggestion error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete suggestion' });
  }
});

export default router;
