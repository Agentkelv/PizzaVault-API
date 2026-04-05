#!/bin/bash
# Deploy PizzaVault Backend to Production

set -e

REMOTE_HOST="20.89.122.166"
REMOTE_USER="dike"
REMOTE_DIR="/home/dike/pizzavault-backend"
LOCAL_DIR="/home/ultra/pizzavault-backend"

echo "═══════════════════════════════════════════════════════════"
echo "  PizzaVault Backend Deployment"
echo "═══════════════════════════════════════════════════════════"
echo ""

# Check syntax
echo "🔍 Checking code syntax..."
if ! node --check "$LOCAL_DIR/src/index.js" 2>/dev/null; then
    echo "❌ Syntax error detected!"
    exit 1
fi
echo "✅ Syntax OK"
echo ""

# Check connection
echo "🔌 Checking connection to VM..."
if ! ssh -o ConnectTimeout=5 -o StrictHostKeyChecking=no $REMOTE_USER@$REMOTE_HOST "echo 'Connected'" 2>/dev/null; then
    echo "❌ Cannot connect to VM. Starting VM..."
    az vm start --name dike --resource-group DIKE_GROUP_01310219
    sleep 30
fi
echo "✅ VM is online"
echo ""

# Create remote directories
echo "📁 Setting up remote directories..."
ssh $REMOTE_USER@$REMOTE_HOST "mkdir -p $REMOTE_DIR/{data,uploads/videos,uploads/thumbnails,logs}"

# Sync files
echo "🚀 Syncing files..."
rsync -avz --delete \
    --exclude 'node_modules' \
    --exclude 'data' \
    --exclude 'uploads' \
    --exclude 'logs' \
    --exclude '.env' \
    "$LOCAL_DIR/" \
    $REMOTE_USER@$REMOTE_HOST:$REMOTE_DIR/

# Install dependencies on remote
echo "📦 Installing dependencies..."
ssh $REMOTE_USER@$REMOTE_HOST "cd $REMOTE_DIR && npm install --production"

# Setup environment
echo "⚙️ Setting up environment..."
ssh $REMOTE_USER@$REMOTE_HOST "
    if [ ! -f $REMOTE_DIR/.env ]; then
        cat > $REMOTE_DIR/.env << 'EOF'
NODE_ENV=production
PORT=5000
JWT_SECRET=pizzavault-production-secret-$(date +%s)
FRONTEND_URL=https://app.pizzavault.store,https://admin.pizzavault.store
EOF
    fi
"

# Check if PM2 is installed
echo "🔧 Checking PM2..."
ssh $REMOTE_USER@$REMOTE_HOST "which pm2 || npm install -g pm2"

# Start/Restart with PM2
echo "🚀 Starting with PM2..."
ssh $REMOTE_USER@$REMOTE_HOST "cd $REMOTE_DIR && pm2 restart ecosystem.config.cjs || pm2 start ecosystem.config.cjs"

# Save PM2 config
echo "💾 Saving PM2 config..."
ssh $REMOTE_USER@$REMOTE_HOST "pm2 save"

# Setup PM2 startup
echo "🔌 Setting up PM2 startup..."
ssh $REMOTE_USER@$REMOTE_HOST "sudo pm2 startup systemd -u dike --hp /home/dike 2>/dev/null || true"

echo ""
echo "═══════════════════════════════════════════════════════════"
echo "  ✅ Deployment Complete!"
echo "═══════════════════════════════════════════════════════════"
echo ""
echo "API URL: https://api.pizzavault.store"
echo "Health:  https://api.pizzavault.store/api/health"
echo ""
echo "PM2 Commands:"
echo "  pm2 logs pizzavault-api     - View logs"
echo "  pm2 restart pizzavault-api - Restart server"
echo "  pm2 status                  - Check status"
echo ""
