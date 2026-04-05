import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

// Get subscription tiers
router.get('/tiers', (req, res) => {
  // Return subscription tier information
  const tiers = [
    {
      id: 'monthly',
      name: 'Monthly',
      price: 9.99,
      currency: 'USD',
      interval: 'month',
      features: ['Unlimited video access', 'HD streaming', 'Download videos', 'Priority support']
    },
    {
      id: 'yearly',
      name: 'Yearly',
      price: 99.99,
      currency: 'USD',
      interval: 'year',
      savings: '17%',
      features: ['Unlimited video access', '4K streaming', 'Download videos', 'Priority support', 'Exclusive content']
    }
  ];

  res.json({ success: true, data: { tiers } });
});

// Get active subscription
router.get('/active', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const subscription = db.prepare(`
      SELECT * FROM subscriptions 
      WHERE user_id = ? AND status = 'active' AND expires_at > ?
      ORDER BY created_at DESC
      LIMIT 1
    `).get(req.user.id, new Date().toISOString());

    res.json({
      success: true,
      data: {
        subscription: subscription || null,
        status: req.user.subscription_status
      }
    });
  } catch (error) {
    console.error('Get subscription error:', error);
    res.status(500).json({ success: false, message: 'Failed to get subscription' });
  }
});

// Create subscription checkout
router.post('/checkout', authenticateToken, (req, res) => {
  try {
    const { tier, payment_method } = req.body;
    const db = getDatabase();

    const prices = { monthly: 9.99, yearly: 99.99 };
    const price = prices[tier];

    if (!price) {
      return res.status(400).json({ success: false, message: 'Invalid tier' });
    }

    // Create payment record
    const paymentId = uuidv4();
    db.prepare(`
      INSERT INTO payments (id, user_id, type, amount, currency, payment_method, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(paymentId, req.user.id, 'subscription', price, 'USD', payment_method, 'pending');

    res.json({
      success: true,
      data: {
        payment_id: paymentId,
        amount: price,
        currency: 'USD',
        tier
      }
    });
  } catch (error) {
    console.error('Checkout error:', error);
    res.status(500).json({ success: false, message: 'Failed to create checkout' });
  }
});

// Cancel subscription
router.post('/cancel', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    db.prepare('UPDATE subscriptions SET status = "canceled", canceled_at = ? WHERE user_id = ? AND status = "active"')
      .run(new Date().toISOString(), req.user.id);

    // Note: User keeps access until end of billing period
    res.json({ success: true, message: 'Subscription will be canceled at end of billing period' });
  } catch (error) {
    console.error('Cancel error:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel subscription' });
  }
});

// Reactivate subscription
router.post('/reactivate', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    // Remove cancellation
    db.prepare('UPDATE subscriptions SET status = "active", canceled_at = NULL WHERE user_id = ? AND status = "canceled"')
      .run(req.user.id);

    res.json({ success: true, message: 'Subscription reactivated' });
  } catch (error) {
    console.error('Reactivate error:', error);
    res.status(500).json({ success: false, message: 'Failed to reactivate subscription' });
  }
});

// Get subscription history
router.get('/history', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const subscriptions = db.prepare(`
      SELECT * FROM subscriptions 
      WHERE user_id = ?
      ORDER BY created_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: { subscriptions } });
  } catch (error) {
    console.error('History error:', error);
    res.status(500).json({ success: false, message: 'Failed to get history' });
  }
});

export default router;
