import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { getDatabase } from '../config/database.js';
import { authenticateToken } from '../middleware/auth.js';

const router = Router();

// Create Stripe checkout
router.post('/stripe/checkout', authenticateToken, (req, res) => {
  try {
    const { amount, type, tier } = req.body;
    const db = getDatabase();

    const paymentId = uuidv4();
    db.prepare(`
      INSERT INTO payments (id, user_id, type, amount, currency, payment_method, payment_provider, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(paymentId, req.user.id, type || 'subscription', amount, 'USD', 'card', 'stripe', 'pending');

    // In production, create actual Stripe session
    res.json({
      success: true,
      data: {
        payment_id: paymentId,
        client_secret: 'pi_' + uuidv4(), // Placeholder
        status: 'requires_action'
      }
    });
  } catch (error) {
    console.error('Stripe checkout error:', error);
    res.status(500).json({ success: false, message: 'Failed to create checkout' });
  }
});

// Create Bitcoin checkout
router.post('/automated/bitcoin/create-checkout', authenticateToken, (req, res) => {
  try {
    const { amount, type } = req.body;
    const db = getDatabase();

    // Create payment record
    const paymentId = uuidv4();
    db.prepare(`
      INSERT INTO payments (id, user_id, type, amount, currency, payment_method, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(paymentId, req.user.id, type || 'purchase', amount, 'USD', 'bitcoin', 'pending');

    // Create Bitcoin payment record
    const btcId = uuidv4();
    const btcAddress = 'bc1' + uuidv4().replace(/-/g, '').substring(0, 30); // Fake address
    
    db.prepare(`
      INSERT INTO bitcoin_payments (id, payment_id, btc_address, btc_amount, exchange_rate)
      VALUES (?, ?, ?, ?, ?)
    `).run(btcId, paymentId, btcAddress, amount / 30000, 30000); // Assume $30k/BTC

    res.json({
      success: true,
      data: {
        payment_id: paymentId,
        btc_address: btcAddress,
        btc_amount: (amount / 30000).toFixed(8),
        exchange_rate: 30000,
        qr_code: `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=bitcoin:${btcAddress}?amount=${(amount / 30000).toFixed(8)}`
      }
    });
  } catch (error) {
    console.error('Bitcoin checkout error:', error);
    res.status(500).json({ success: false, message: 'Failed to create checkout' });
  }
});

// Verify Bitcoin payment
router.post('/automated/bitcoin/verify', authenticateToken, (req, res) => {
  try {
    const { payment_id } = req.body;
    const db = getDatabase();

    const btcPayment = db.prepare('SELECT * FROM bitcoin_payments WHERE payment_id = ?').get(payment_id);
    
    if (!btcPayment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    // In production, verify on blockchain
    // For now, simulate verification
    res.json({
      success: true,
      data: {
        status: 'pending',
        confirmations: 0,
        required_confirmations: 3
      }
    });
  } catch (error) {
    console.error('Verify error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify payment' });
  }
});

// Check payment status
router.get('/automated/status/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const payment = db.prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?').get(id, req.user.id);
    
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    res.json({
      success: true,
      data: { payment }
    });
  } catch (error) {
    console.error('Status error:', error);
    res.status(500).json({ success: false, message: 'Failed to get status' });
  }
});

// Check Bitcoin payment (alias)
router.get('/bitcoin/check-payment/:id', authenticateToken, (req, res) => {
  try {
    const { id } = req.params;
    const db = getDatabase();

    const btcPayment = db.prepare('SELECT * FROM bitcoin_payments WHERE payment_id = ?').get(id);
    
    if (!btcPayment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    res.json({
      success: true,
      data: {
        status: btcPayment.status,
        confirmations: btcPayment.confirmations,
        transaction_hash: btcPayment.transaction_hash
      }
    });
  } catch (error) {
    console.error('Check error:', error);
    res.status(500).json({ success: false, message: 'Failed to check payment' });
  }
});

// Stripe webhook
router.post('/stripe-webhook', (req, res) => {
  try {
    const { type, data } = req.body;
    const db = getDatabase();

    if (type === 'payment_intent.succeeded') {
      const paymentIntent = data.object;
      const metadata = paymentIntent.metadata || {};
      
      if (metadata.payment_id) {
        db.prepare('UPDATE payments SET status = "completed", updated_at = ? WHERE id = ?')
          .run(new Date().toISOString(), metadata.payment_id);

        // Activate subscription if applicable
        const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(metadata.payment_id);
        if (payment && payment.type === 'subscription') {
          const expiresAt = new Date();
          expiresAt.setMonth(expiresAt.getMonth() + 1);
          
          db.prepare(`
            INSERT INTO subscriptions (id, user_id, tier, status, amount, currency, payment_method, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(uuidv4(), payment.user_id, 'monthly', 'active', payment.amount, payment.currency, 'stripe', expiresAt.toISOString());

          db.prepare('UPDATE users SET subscription_status = ?, subscription_expires_at = ? WHERE id = ?')
            .run('active', expiresAt.toISOString(), payment.user_id);
        }
      }
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Webhook error:', error);
    res.status(500).json({ success: false });
  }
});

// Get payment history
router.get('/history', authenticateToken, (req, res) => {
  try {
    const db = getDatabase();
    
    const payments = db.prepare(`
      SELECT * FROM payments 
      WHERE user_id = ? 
      ORDER BY created_at DESC
    `).all(req.user.id);

    res.json({ success: true, data: { payments } });
  } catch (error) {
    console.error('History error:', error);
    res.status(500).json({ success: false, message: 'Failed to get history' });
  }
});

export default router;
