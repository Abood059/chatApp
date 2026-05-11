# Multi-Tenant Chat SaaS Application

## نظرة عامة

تطبيق دردشة متعدد المستأجرين (Multi-Tenant SaaS) مبني باستخدام Node.js و Express مع بنية خدمية (Service Layer) قوية. يدعم التطبيق الاتصالات في الوقت الفعلي عبر WebSocket، مع عزل تام للبيانات بين المستأجرين المختلفين.

---

## 🏗️ البنية المعمارية

### 📋 الهيكل العام
```
myChat/
├── app.js                 # نقطة الدخول الرئيسية للتطبيق
├── config/                # إعدادات التكوين
│   ├── database.js         # إعدادات قاعدة البيانات
│   ├── redis.js           # إعدادات Redis
│   └── logger.js          # إعدادات التسجيل
├── modules/               # الوحدات النمطية (Modular Architecture)
│   ├── auth/             # وحدة المصادقة
│   ├── chat/             # وحدة الدردشة
│   ├── tenant/            # وحدة المستأجرين
│   └── superadmin/       # وحدة المدير العام
├── services/              # طبقة الخدمات (Service Layer)
│   ├── authService.js     # خدمة المصادقة
│   ├── chatService.js     # خدمة الدردشة
│   ├── tenantService.js    # خدمة المستأجرين
│   └── websocketService.js # خدمة WebSocket
├── middleware/            # البرمجيات الوسيطة
│   ├── authRedirect.js    # تحويل المصادقة
│   ├── rateLimiter.js    # تقييد المعدل
│   └── superAdminAuth.js # مصادقة المدير العام
└── monitoring/           # المراقبة والأداء
    ├── grafana/          # لوحات Grafana
    └── prometheus.yml     # إعدادات Prometheus
```

---

## 🏢 نظام تعدد المستأجرين (Multi-Tenancy)

### 🎯 المفهوم الأساسي
تعدد المستأجرين هو بنية معمارية تسمح بتشغيل نسخة واحدة من التطبيق لعدة عملاء (مستأجرين)، مع عزل تام للبيانات والموارد بين كل مستأجر والآخر.

### 🔐 آليات العزل

#### 1. **عزل البيانات (Data Isolation)**
```javascript
// كل طلب يحدد المستأجر
const tenantId = req.user.tenantId;

// الاستعلامات تشمل المستأجر فقط
const rooms = await Room.find({ tenantId });
```

#### 2. **عزل المستخدمين (User Isolation)**
```javascript
// المستخدمون مرتبطون بالمستأجر
const userSchema = new mongoose.Schema({
  username: String,
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' },
  // ...
});
```

#### 3. **عزل التخزين المؤقت (Cache Isolation)**
```javascript
// مفاتيح Redis معزولة بالمستأجر
const cacheKey = `user:${tenantId}:${username}`;
const roomKey = `room:${tenantId}:${roomName}`;
```

### 📊 أنواع المستأجرين

#### **المستأجر النشط (Active Tenant)**
- يمكنه الوصول إلى جميع الميزات
- عدد محدد من المستخدمين
- حالة اشتراك نشطة

#### **المستأجر التجريبي (Trial Tenant)**
- ميزات محدودة
- فترة تجريبية محددة
- عدد أقل من المستخدمين

#### **المستأجر المعلق (Suspended Tenant)**
- لا يمكنه الوصول للتطبيق
- البيانات محفوظة
- يمكن إعادة التفعيل

---

## 🧩 الوحدات النمطية (Modular Architecture)

### 📁 هيكل الوحدة النمطية
كل وحدة تتبع الهيكل التالي:
```
module/
├── controller.js    # التحكم في الطلبات والاستجابات
├── model.js        # نماذج قاعدة البيانات
├── routes.js       # تعريف المسارات
└── middleware.js   # برمجيات وسيطة خاصة بالوحدة
```

### 🎯 فوائد البنية النمطية

#### 1. **الفصل والمسؤولية (Separation of Concerns)**
- كل وحدة مسؤولة عن وظيفة محددة
- سهولة الصيانة والتطوير
- إعادة استخدام الكود

#### 2. **قابلية التوسع (Scalability)**
- إضافة وحدات جديدة بسهولة
- تعديل وحدات موجودة دون التأثير على الأخرى
- اختبار كل وحدة بشكل مستقل

#### 3. **التنظيم والوضوح (Organization & Clarity)**
- هيكل واضح ومفهوم
- سهولة فهم الكود
- تقليل الأخطاء البرمجية

---

## 🚀 طبقة الخدمات (Service Layer)

### 🎯 الغرض والفوائد

#### **فصل منطق الأعمال (Business Logic Separation)**
```javascript
// Controller بسيط وواضح
const createTenant = async (req, res, next) => {
  try {
    const tenant = await tenantService.createTenant(req.body);
    res.status(201).json({ success: true, data: tenant });
  } catch (error) {
    next(error);
  }
};
```

#### **إعادة استخدام الخدمات (Service Reusability)**
```javascript
// نفس الخدمة تستخدم في أماكن متعددة
const tenantService = container.get('tenantService');
```

#### **سهولة الاختبار (Testability)**
```javascript
// اختبار الخدمة بشكل مستقل
describe('TenantService', () => {
  it('should create tenant', async () => {
    const result = await tenantService.createTenant(mockData);
    expect(result).toBeDefined();
  });
});
```

### 📦 حاوية الخدمات (Service Container)

#### **حقن التبعيات (Dependency Injection)**
```javascript
// تسجيل الخدمات
container.register('tenantService', (deps) => new TenantService(deps), {
  dependencies: ['database', 'redis', 'logger'],
  singleton: true
});

// استخدام الخدمات
const tenantService = req.container.get('tenantService');
```

---

## 🔄 WebSocket في الوقت الفعلي

### 🌐 بنية WebSocket

#### **طبقات WebSocket**
1. **طبقة المصادقة (Authentication Layer)**
   - التحقق من JWT token
   - التحقق من صلاحيات المستخدم
   - تقييد المعدل (Rate Limiting)

2. **طبقة الغرف (Room Management Layer)**
   - الانضمام إلى الغرف
   - مغادرة الغرف
   - إدارة وجود المستخدمين

3. **طبقة الرسائل (Messaging Layer)**
   - إرسال الرسائل
   - بث الرسائل للمستخدمين
   - التحقق من محتوى الرسائل

#### **مثال اتصال WebSocket**
```javascript
// اتصال العميل
const socket = io('http://localhost:3000', {
  auth: { token: userToken }
});

// الانضمام لغرفة
socket.emit('join_room', { roomId: 'room123' });

// إرسال رسالة
socket.emit('send_message', {
  roomId: 'room123',
  content: 'مرحباً بالجميع!'
});
```

---

## 🛡️ الأمان والحماية

### 🔐 المصادقة والتفويض

#### **JWT Token Security**
```javascript
// إنشاء token آمن
const token = jwt.sign(
  { userId: user._id, tenantId: user.tenantId },
  process.env.JWT_SECRET,
  { expiresIn: '24h' }
);
```

#### **Password Security**
```javascript
// متطلبات كلمة المرور القوية
- 8 أحرف على الأقل
- حرف صغير واحد
- حرف كبير واحد
- رقم واحد
- حرف خاص واحد
```

### 🚦 Rate Limiting

#### **تقييد المعدل لكل مستأجر**
```javascript
// Redis-based rate limiting
const rateLimitKey = `rate:${tenantId}:${userId}`;
const currentCount = await redis.incr(rateLimitKey);
```

#### **WebSocket Rate Limiting**
```javascript
// 100 حدث في الدقيقة لكل مستخدم
if (currentCount > 100) {
  return next(new Error('Rate limit exceeded'));
}
```

---

## 📊 المراقبة والأداء

### 📈 المقاييس (Metrics)

#### **مقاييس التطبيق**
- وقت استجابة API
- عدد المستخدمين المتصلين
- عدد الغرف النشطة
- استخدام الذاكرة
- حالة الخدمات

#### **مقاييس WebSocket**
- عدد الاتصالات النشطة
- معدل الرسائل في الثانية
- وقت استجابة WebSocket
- معدل انقطاع الاتصال

### 📊 Grafana Dashboards

#### **لوحات المراقبة**
- System Overview
- WebSocket Metrics
- Database Performance
- User Activity

---

## 🚀 التثبيت والتشغيل

### 📋 المتطلبات

#### **Node.js**
- الإصدار 16 أو أحدث
- npm أو yarn

#### **قواعد البيانات**
- MongoDB (للبيانات الرئيسية)
- Redis (للتخزين المؤقت والجلسات)

#### **المتغيرات البيئية**
```bash
NODE_ENV=development
PORT=3000
MONGODB_URI=mongodb://localhost:27017/mychat
REDIS_URL=redis://localhost:6379
JWT_SECRET=your-super-secret-key
FRONTEND_URL=http://localhost:3000
```

### 🔄 خطوات التثبيت

```bash
# 1. نسخ المشروع
git clone <repository-url>
cd myChat

# 2. تثبيت الاعتماديات
npm install

# 3. إعداد المتغيرات البيئية
cp .env.example .env
# تعديل .env بالقيم الصحيحة

# 4. تشغيل قواعد البيانات
docker-compose up -d mongodb redis

# 5. تشغيل التطبيق
npm run dev
```

---

## 🧪 الاختبار

### 📋 أنواع الاختبارات

#### **اختبارات التكامل (Integration Tests)**
```bash
npm run test:integration
```
- اختبار جميع endpoints
- اختبار WebSocket connections
- اختبار تدفق المستخدم الكامل

#### **اختبارات الحمل (Load Tests)**
```bash
npm test
```
- اختبار الأداء تحت الحمل
- اختبار عدد كبير من المستخدمين
- اختبار WebSocket تحت الحمل

#### **اختبارات شاملة (Comprehensive Tests)**
```bash
node comprehensive-test.js
```
- اختبار جميع الوحدات
- اختبار حالات الحدود
- اختبار الأمان

---

## 📚 وثائق API

### 🔗 نقاط النهاية الرئيسية

#### **المصادقة (Authentication)**
```
POST /api/auth/register    # تسجيل مستخدم جديد
POST /api/auth/login       # تسجيل دخول مستخدم
GET  /api/auth/profile     # الحصول على بيانات المستخدم
```

#### **المستأجرين (Tenants)**
```
POST /api/tenants/register  # إنشاء مستأجر جديد
GET  /api/tenants          # الحصول على قائمة المستأجرين
GET  /api/tenants/:id      # الحصول على بيانات مستأجر محدد
```

#### **الدردشة (Chat)**
```
GET  /api/chat/rooms              # الحصول على غرف المستخدم
POST /api/chat/rooms              # إنشاء غرفة جديدة
GET  /api/chat/rooms/:id          # الحصول على بيانات غرفة
POST /api/chat/rooms/:id/join      # الانضمام لغرفة
POST /api/chat/rooms/:id/messages   # إرسال رسالة في غرفة
```

#### **المدير العام (SuperAdmin)**
```
GET /api/superadmin/stats     # إحصائيات النظام
GET /api/superadmin/tenants   # إدارة المستأجرين
GET /api/superadmin/users     # إدارة المستخدمين
```

---

## 🔧 التطوير والتخصيص

### ➕ إضافة وحدة جديدة

1. **إنشاء مجلد الوحدة**
```bash
mkdir modules/newModule
touch modules/newModule/{controller,model,routes,middleware}.js
```

2. **إنشاء النموذج (Model)**
```javascript
const mongoose = require('mongoose');

const newModelSchema = new mongoose.Schema({
  name: String,
  tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' },
  // ...
});

module.exports = mongoose.model('NewModel', newModelSchema);
```

3. **إنشاء الخدمة (Service)**
```javascript
class NewService {
  constructor({ database, redis, logger }) {
    this.database = database;
    this.redis = redis;
    this.logger = logger;
  }
  
  async createNew(data, tenantId) {
    // منطق العمل هنا
  }
}
```

4. **تسجيل الوحدة في app.js**
```javascript
const newModuleRoutes = require('./modules/newModule/routes');
app.use('/api/newmodule', newModuleRoutes);
```

### 🎯 أفضل الممارسات

#### **أمان البيانات**
- دائماً تضمين tenantId في الاستعلامات
- التحقق من صلاحيات المستخدم
- استخدام prepared statements لمنع SQL injection

#### **أداء النظام**
- استخدام Redis للتخزين المؤقت
- تحسين استعلامات قاعدة البيانات
- مراقبة استخدام الموارد

#### **جودة الكود**
- اتباع ESLint rules
- كتابة اختبارات للكود الجديد
- توثيق الوظائف المعقدة

---

## 🚀 النشر والإنتاج

### 🐳 Docker Deployment

#### **Dockerfile**
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["npm", "start"]
```

#### **Docker Compose**
```yaml
version: '3.8'
services:
  app:
    build: .
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
    depends_on:
      - mongodb
      - redis
  
  mongodb:
    image: mongo:6
    volumes:
      - mongodb_data:/data/db
  
  redis:
    image: redis:7-alpine
    volumes:
      - redis_data:/data
```

### ☁️ Cloud Deployment

#### **متطلبات الإنتاج**
- Load Balancer
- SSL Certificate
- Environment Variables
- Monitoring Setup
- Backup Strategy

---

## 🤝 المساهمة والتطوير

### 📋 إرشادات المساهمة

1. **Fork المشروع**
2. **إنشاء فرع جديد**
3. **إجراء التغييرات**
4. **كتابة الاختبارات**
5. **إرسال Pull Request**

### 🐛 الإبلاغ عن المشاكل

- استخدام GitHub Issues
- تضمين الخطوات لتكرار المشكلة
- إضافة معلومات البيئة
- إرفاق السجلات إن وجدت

---

## 📞 الدعم والاتصال

### 📧 معلومات الاتصال
- **Email**: support@example.com
- **Documentation**: [API Documentation](./API-DOCUMENTATION.md)
- **Issues**: [GitHub Issues](https://github.com/your-repo/issues)

### 📊 حالة النظام
- **Health Check**: `GET /api/health`
- **Metrics**: `GET /api/metrics`
- **Status Page**: https://status.example.com

---

## 📜 الترخيص

هذا المشروع مرخص تحت رخصة MIT - يمكن استخدامه وتعديله وتوزيعه بحرية.

---

**ملاحظة:** هذا المشروع مثال على بنية SaaS متعددة المستأجرين قابلة للتطوير والإنتاج. يركز على الأمان والأداء وقابلية التوسع.
