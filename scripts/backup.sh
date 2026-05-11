#!/bin/bash

# Backup script for Chat Application
# Creates backups of MongoDB and Redis data

set -e

# Configuration
BACKUP_DIR="/backups"
DATE=$(date +%Y%m%d_%H%M%S)
MONGODB_CONTAINER="chat-mongodb"
REDIS_CONTAINER="chat-redis"
RETENTION_DAYS=7

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

print_status() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Create backup directory
mkdir -p $BACKUP_DIR

# MongoDB backup
backup_mongodb() {
    print_status "Starting MongoDB backup..."
    
    MONGODB_BACKUP_FILE="$BACKUP_DIR/mongodb_backup_$DATE.gz"
    
    docker exec $MONGODB_CONTAINER mongodump --db chat-saas --gzip --archive=/tmp/mongodb_backup.gz
    
    docker cp $MONGODB_CONTAINER:/tmp/mongodb_backup.gz $MONGODB_BACKUP_FILE
    
    if [ $? -eq 0 ]; then
        print_status "MongoDB backup completed: $MONGODB_BACKUP_FILE"
    else
        print_error "MongoDB backup failed"
        exit 1
    fi
}

# Redis backup
backup_redis() {
    print_status "Starting Redis backup..."
    
    REDIS_BACKUP_FILE="$BACKUP_DIR/redis_backup_$DATE.rdb"
    
    docker exec $REDIS_CONTAINER redis-cli BGSAVE
    
    # Wait for background save to complete
    while [ "$(docker exec $REDIS_CONTAINER redis-cli LASTSAVE)" = "$(docker exec $REDIS_CONTAINER redis-cli LASTSAVE)" ]; do
        sleep 1
    done
    
    docker cp $REDIS_CONTAINER:/data/dump.rdb $REDIS_BACKUP_FILE
    
    if [ $? -eq 0 ]; then
        print_status "Redis backup completed: $REDIS_BACKUP_FILE"
    else
        print_error "Redis backup failed"
        exit 1
    fi
}

# Clean old backups
cleanup_old_backups() {
    print_status "Cleaning up old backups (older than $RETENTION_DAYS days)..."
    
    find $BACKUP_DIR -name "mongodb_backup_*.gz" -mtime +$RETENTION_DAYS -delete
    find $BACKUP_DIR -name "redis_backup_*.rdb" -mtime +$RETENTION_DAYS -delete
    
    print_status "Old backups cleaned up"
}

# Verify backups
verify_backups() {
    print_status "Verifying backup files..."
    
    if [ -f "$MONGODB_BACKUP_FILE" ] && [ -s "$MONGODB_BACKUP_FILE" ]; then
        print_status "MongoDB backup file verified"
    else
        print_error "MongoDB backup file is missing or empty"
        exit 1
    fi
    
    if [ -f "$REDIS_BACKUP_FILE" ] && [ -s "$REDIS_BACKUP_FILE" ]; then
        print_status "Redis backup file verified"
    else
        print_error "Redis backup file is missing or empty"
        exit 1
    fi
}

# Main backup process
main() {
    print_status "Starting backup process..."
    
    backup_mongodb
    backup_redis
    verify_backups
    cleanup_old_backups
    
    print_status "Backup process completed successfully!"
    print_status "Backup location: $BACKUP_DIR"
}

# Restore function
restore() {
    RESTORE_DATE=$1
    
    if [ -z "$RESTORE_DATE" ]; then
        print_error "Please provide restore date (format: YYYYMMDD_HHMMSS)"
        exit 1
    fi
    
    MONGODB_RESTORE_FILE="$BACKUP_DIR/mongodb_backup_$RESTORE_DATE.gz"
    REDIS_RESTORE_FILE="$BACKUP_DIR/redis_backup_$RESTORE_DATE.rdb"
    
    if [ ! -f "$MONGODB_RESTORE_FILE" ]; then
        print_error "MongoDB backup file not found: $MONGODB_RESTORE_FILE"
        exit 1
    fi
    
    if [ ! -f "$REDIS_RESTORE_FILE" ]; then
        print_error "Redis backup file not found: $REDIS_RESTORE_FILE"
        exit 1
    fi
    
    print_warning "This will replace current data. Are you sure? (y/N)"
    read -r confirmation
    
    if [ "$confirmation" != "y" ]; then
        print_status "Restore cancelled"
        exit 0
    fi
    
    print_status "Starting restore process..."
    
    # Restore MongoDB
    docker cp $MONGODB_RESTORE_FILE $MONGODB_CONTAINER:/tmp/mongodb_restore.gz
    docker exec $MONGODB_CONTAINER mongorestore --db chat-saas --gzip --archive=/tmp/mongodb_restore.gz --drop
    
    # Restore Redis
    docker cp $REDIS_RESTORE_FILE $REDIS_CONTAINER:/data/dump.rdb
    docker restart $REDIS_CONTAINER
    
    print_status "Restore process completed!"
}

# Handle arguments
case "${1:-}" in
    "restore")
        restore $2
        ;;
    *)
        main
        ;;
esac
