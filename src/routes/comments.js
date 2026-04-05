import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.js';

const router = Router();

// Get comments for a video
router.get('/videos/:id/comments', optionalAuth, (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 50, offset = 0 } = req.query;
    const db = getDatabase();

    // Check video exists
    const video = db.prepare('SELECT id FROM videos WHERE id = ?').get(id);
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    // Get top-level comments
    const comments = db.prepare(`
      SELECT c.*, u.name as user_name, u.avatar as user_avatar
      FROM comments c
      JOIN users u ON c.user_id = u.id
      WHERE c.video_id = ? AND c.parent_id IS NULL
      ORDER BY c.created_at DESC
      LIMIT ? OFFSET ?
    `).all(id, parseInt(limit), parseInt(offset));

    // Get reactions for each comment
    for (const comment of comments) {
      const reactions = db.prepare(`
        SELECT reaction, COUNT(*) as count
        FROM comment_reactions
        WHERE comment_id = ?
        GROUP BY reaction
      `).all(comment.id);
      comment.reactions = reactions;

      // Check if user reacted
      if (req.user) {
        const userReaction = db.prepare('SELECT reaction FROM comment_reactions WHERE comment_id = ? AND user_id = ?')
          .get(comment.id, req.user.id);
        comment.user_reaction = userReaction ? userReaction.reaction : null;
      }

      // Get replies
      const replies = db.prepare(`
        SELECT c.*, u.name as user_name, u.avatar as user_avatar
        FROM comments c
        JOIN users u ON c.user_id = u.id
        WHERE c.parent_id = ?
        ORDER BY c.created_at ASC
        LIMIT 10
      `).all(comment.id);
      comment.replies = replies;
    }

    res.json({ success: true, data: { comments, count: comments.length } });
  } catch (error) {
    console.error('Get comments error:', error);
    res.status(500).json({ success: false, message: 'Failed to get comments' });
  }
});

// Post comment
router.post('/videos/:id/comments', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const { content, parent_id } = req.body;

    if (!content || content.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'Comment content required' });
    }

    const db = getDatabase();

    // Check video exists
    const video = db.prepare('SELECT id FROM videos WHERE id = ?').get(id);
    if (!video) {
      return res.status(404).json({ success: false, message: 'Video not found' });
    }

    const commentId = uuidv4();
    db.prepare(`
      INSERT INTO comments (id, user_id, video_id, parent_id, content)
      VALUES (?, ?, ?, ?, ?)
    `).run(commentId, req.user.id, id, parent_id || null, content.trim());

    // Get created comment with user info
    const comment = db.prepare(`
      SELECT c.*, u.name as user_name, u.avatar as user_avatar
      FROM comments c
      JOIN users u ON c.user_id = u.id
      WHERE c.id = ?
    `).get(commentId);

    res.status(201).json({ success: true, data: { comment } });
  } catch (error) {
    console.error('Post comment error:', error);
    res.status(500).json({ success: false, message: 'Failed to post comment' });
  }
});

// Edit comment
router.put('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const { content } = req.body;
    const db = getDatabase();

    const comment = db.prepare('SELECT user_id FROM comments WHERE id = ?').get(id);
    if (!comment) {
      return res.status(404).json({ success: false, message: 'Comment not found' });
    }

    // Only author or admin can edit
    if (comment.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    db.prepare('UPDATE comments SET content = ?, is_edited = 1, updated_at = ? WHERE id = ?')
      .run(content.trim(), new Date().toISOString(), id);

    res.json({ success: true, message: 'Comment updated' });
  } catch (error) {
    console.error('Edit comment error:', error);
    res.status(500).json({ success: false, message: 'Failed to edit comment' });
  }
});

// Delete comment
router.delete('/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const comment = db.prepare('SELECT user_id FROM comments WHERE id = ?').get(id);
    if (!comment) {
      return res.status(404).json({ success: false, message: 'Comment not found' });
    }

    // Only author or admin can delete
    if (comment.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    db.prepare('DELETE FROM comments WHERE id = ?').run(id);

    res.json({ success: true, message: 'Comment deleted' });
  } catch (error) {
    console.error('Delete comment error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete comment' });
  }
});

// React to comment
router.post('/:id/react', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const { reaction } = req.body;
    const db = getDatabase();

    if (!reaction) {
      return res.status(400).json({ success: false, message: 'Reaction required' });
    }

    // Check if user already reacted
    const existing = db.prepare('SELECT id FROM comment_reactions WHERE comment_id = ? AND user_id = ?')
      .get(id, req.user.id);

    if (existing) {
      // Update reaction
      db.prepare('UPDATE comment_reactions SET reaction = ? WHERE id = ?').run(reaction, existing.id);
    } else {
      // Add new reaction
      db.prepare('INSERT INTO comment_reactions (id, comment_id, user_id, reaction) VALUES (?, ?, ?, ?)')
        .run(uuidv4(), id, req.user.id, reaction);
    }

    // Update comment likes count
    const likes = db.prepare('SELECT COUNT(*) as count FROM comment_reactions WHERE comment_id = ?').get(id).count;
    db.prepare('UPDATE comments SET likes = ? WHERE id = ?').run(likes, id);

    res.json({ success: true, message: 'Reaction added' });
  } catch (error) {
    console.error('React error:', error);
    res.status(500).json({ success: false, message: 'Failed to add reaction' });
  }
});

export default router;
