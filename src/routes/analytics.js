import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { optionalAuth } from '../middleware/auth.js';

const router = Router();

// Start analytics session
router.post('/session/start', optionalAuth, (req, res) => {
  try {
    const db = getDatabase();
    const sessionToken = uuidv4();
    
    const userAgent = req.headers['user-agent'] || '';
    const deviceType = /Mobile|Android|iPhone|iPad/i.test(userAgent) ? 'mobile' : 'desktop';
    
    db.prepare(`
      INSERT INTO analytics_sessions (id, user_id, session_token, ip_address, user_agent, device_type, browser, country, started_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      req.user?.id || null,
      sessionToken,
      req.ip,
      userAgent,
      deviceType,
      getBrowser(userAgent),
      req.headers['cf-ipcountry'] || 'unknown',
      new Date().toISOString()
    );

    res.json({ success: true, data: { session_token: sessionToken } });
  } catch (error) {
    console.error('Session start error:', error);
    res.status(500).json({ success: false });
  }
});

// Session heartbeat
router.post('/session/heartbeat', (req, res) => {
  try {
    const { session_token } = req.body;
    const db = getDatabase();

    db.prepare('UPDATE analytics_sessions SET last_activity_at = ? WHERE session_token = ?')
      .run(new Date().toISOString(), session_token);

    res.json({ success: true });
  } catch (error) {
    console.error('Heartbeat error:', error);
    res.status(500).json({ success: false });
  }
});

// End session
router.post('/session/end', (req, res) => {
  try {
    const { session_token } = req.body;
    const db = getDatabase();

    db.prepare('UPDATE analytics_sessions SET ended_at = ? WHERE session_token = ?')
      .run(new Date().toISOString(), session_token);

    res.json({ success: true });
  } catch (error) {
    console.error('Session end error:', error);
    res.status(500).json({ success: false });
  }
});

// Track event
router.post('/event', optionalAuth, (req, res) => {
  try {
    const { session_token, event_type, data, page_url, referrer_url } = req.body;
    const db = getDatabase();

    db.prepare(`
      INSERT INTO analytics_events (id, session_id, user_id, event_type, data, page_url, referrer_url)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      session_token,
      req.user?.id || null,
      event_type,
      JSON.stringify(data),
      page_url,
      referrer_url
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Event error:', error);
    res.status(500).json({ success: false });
  }
});

// Track video view
router.post('/video-view', optionalAuth, (req, res) => {
  try {
    const { session_token, video_id, watch_duration, completion_rate } = req.body;
    const db = getDatabase();

    db.prepare(`
      INSERT INTO analytics_events (id, session_id, user_id, event_type, video_id, data)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      session_token,
      req.user?.id || null,
      'video_view',
      video_id,
      JSON.stringify({ watch_duration, completion_rate })
    );

    res.json({ success: true });
  } catch (error) {
    console.error('Video view error:', error);
    res.status(500).json({ success: false });
  }
});

// Helper functions
function getBrowser(userAgent) {
  if (/Chrome/i.test(userAgent)) return 'chrome';
  if (/Firefox/i.test(userAgent)) return 'firefox';
  if (/Safari/i.test(userAgent)) return 'safari';
  if (/Edge/i.test(userAgent)) return 'edge';
  return 'other';
}

export default router;
