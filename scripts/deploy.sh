#!/bin/bash

# Production Deployment Script for Optimized Chat Application
# This script handles the complete deployment process

set -e  # Exit on any error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Configuration
PROJECT_NAME="chat-saas-optimized"
DOCKER_REGISTRY="your-registry.com"
VERSION=${1:-"latest"}

echo -e "${GREEN}🚀 Starting deployment of ${PROJECT_NAME} v${VERSION}${NC}"

# Function to check if command exists
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Function to print status
print_status() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

# Function to print warning
print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

# Function to print error
print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
    exit 1
}

# Check prerequisites
check_prerequisites() {
    print_status "Checking prerequisites..."
    
    if ! command_exists docker; then
        print_error "Docker is not installed"
    fi
    
    if ! command_exists docker-compose; then
        print_error "Docker Compose is not installed"
    fi
    
    if ! command_exists curl; then
        print_error "curl is not installed"
    fi
    
    print_status "Prerequisites check passed ✓"
}

# Setup environment
setup_environment() {
    print_status "Setting up environment..."
    
    # Copy optimized environment file
    if [ ! -f .env ]; then
        cp .env.optimized .env
        print_warning "Created .env from .env.optimized. Please review and update the values."
    fi
    
    # Create necessary directories
    mkdir -p logs nginx/ssl monitoring/grafana/dashboards monitoring/grafana/datasources
    
    print_status "Environment setup completed ✓"
}

# Build Docker images
build_images() {
    print_status "Building Docker images..."
    
    # Build main application
    docker build -f Dockerfile.optimized -t ${PROJECT_NAME}:${VERSION} .
    
    # Build load test image
    docker build -f Dockerfile.loadtest -t ${PROJECT_NAME}-loadtest:${VERSION} .
    
    print_status "Docker images built successfully ✓"
}

# Run database migrations
run_migrations() {
    print_status "Running database migrations..."
    
    # Start database services
    docker-compose -f docker-compose.optimized.yml up -d mongodb redis
    
    # Wait for databases to be ready
    print_status "Waiting for databases to be ready..."
    
    # Wait for MongoDB
    timeout 60 bash -c 'until docker exec chat-mongodb mongo --eval "db.adminCommand(\"ping\")"; do sleep 2; done'
    
    # Wait for Redis
    timeout 60 bash -c 'until docker exec chat-redis redis-cli ping; do sleep 2; done'
    
    print_status "Databases are ready ✓"
}

# Deploy application
deploy_application() {
    print_status "Deploying application..."
    
    # Stop existing services
    docker-compose -f docker-compose.optimized.yml down
    
    # Start all services
    docker-compose -f docker-compose.optimized.yml up -d
    
    print_status "Application deployed ✓"
}

# Health checks
health_checks() {
    print_status "Performing health checks..."
    
    # Wait for services to start
    sleep 30
    
    # Check application health
    for i in {1..10}; do
        if curl -f http://localhost/api/health >/dev/null 2>&1; then
            print_status "Application health check passed ✓"
            break
        else
            print_warning "Health check attempt $i/10 failed, retrying..."
            sleep 10
        fi
        
        if [ $i -eq 10 ]; then
            print_error "Application health check failed after 10 attempts"
        fi
    done
    
    # Check individual services
    print_status "Checking individual services..."
    
    # MongoDB
    if docker exec chat-mongodb mongo --eval "db.adminCommand(\"ping\")" >/dev/null 2>&1; then
        print_status "MongoDB is healthy ✓"
    else
        print_error "MongoDB health check failed"
    fi
    
    # Redis
    if docker exec chat-redis redis-cli ping >/dev/null 2>&1; then
        print_status "Redis is healthy ✓"
    else
        print_error "Redis health check failed"
    fi
    
    # Nginx
    if curl -f http://localhost/health >/dev/null 2>&1; then
        print_status "Nginx is healthy ✓"
    else
        print_error "Nginx health check failed"
    fi
}

# Run load tests
run_load_tests() {
    if [ "$SKIP_LOAD_TESTS" != "true" ]; then
        print_status "Running load tests..."
        
        # Basic load test
        docker-compose -f docker-compose.optimized.yml run --rm load-tester \
            CONCURRENT_USERS=100 TEST_DURATION=60000
        
        print_status "Load tests completed ✓"
    else
        print_warning "Skipping load tests (SKIP_LOAD_TESTS=true)"
    fi
}

# Setup monitoring
setup_monitoring() {
    print_status "Setting up monitoring..."
    
    # Check if Grafana is accessible
    sleep 30
    
    if curl -f http://localhost:3001/api/health >/dev/null 2>&1; then
        print_status "Grafana is accessible at http://localhost:3001 ✓"
        print_warning "Default credentials: admin/admin123 (please change!)"
    else
        print_warning "Grafana may still be starting up"
    fi
    
    if curl -f http://localhost:9090/-/healthy >/dev/null 2>&1; then
        print_status "Prometheus is accessible at http://localhost:9090 ✓"
    else
        print_warning "Prometheus may still be starting up"
    fi
}

# Print deployment summary
print_summary() {
    echo ""
    echo -e "${GREEN}🎉 Deployment completed successfully!${NC}"
    echo ""
    echo "📊 Services running:"
    echo "  • Chat Application: http://localhost"
    echo "  • API Health Check: http://localhost/api/health"
    echo "  • API Metrics: http://localhost/api/metrics"
    echo "  • Grafana Dashboard: http://localhost:3001"
    echo "  • Prometheus: http://localhost:9090"
    echo ""
    echo "🔧 Management commands:"
    echo "  • View logs: docker-compose -f docker-compose.optimized.yml logs -f"
    echo "  • Scale app: docker-compose -f docker-compose.optimized.yml up -d --scale chat-app=3"
    echo "  • Stop services: docker-compose -f docker-compose.optimized.yml down"
    echo "  • Restart services: docker-compose -f docker-compose.optimized.yml restart"
    echo ""
    echo "📈 Load testing:"
    echo "  • Run load test: docker-compose -f docker-compose.optimized.yml run --rm load-tester"
    echo "  • Custom test: CONCURRENT_USERS=500 docker-compose -f docker-compose.optimized.yml run --rm load-tester"
    echo ""
    echo -e "${YELLOW}⚠️ Important reminders:${NC}"
    echo "  • Update JWT_SECRET in .env with a secure value"
    echo "  • Configure SSL certificates for production"
    echo "  • Set up proper backup strategies"
    echo "  • Monitor system resources and scale as needed"
}

# Main deployment flow
main() {
    print_status "Starting deployment process..."
    
    check_prerequisites
    setup_environment
    build_images
    run_migrations
    deploy_application
    health_checks
    run_load_tests
    setup_monitoring
    print_summary
    
    echo -e "${GREEN}✅ Deployment completed successfully!${NC}"
}

# Handle script arguments
case "${1:-}" in
    "build")
        build_images
        ;;
    "deploy")
        deploy_application
        ;;
    "test")
        run_load_tests
        ;;
    "health")
        health_checks
        ;;
    "logs")
        docker-compose -f docker-compose.optimized.yml logs -f
        ;;
    "stop")
        docker-compose -f docker-compose.optimized.yml down
        ;;
    "restart")
        docker-compose -f docker-compose.optimized.yml restart
        ;;
    "scale")
        SCALE=${2:-3}
        docker-compose -f docker-compose.optimized.yml up -d --scale chat-app=$SCALE
        ;;
    *)
        main
        ;;
esac
