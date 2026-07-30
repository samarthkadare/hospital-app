const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const frontendDir = path.join(__dirname, '..', 'frontend');
const dataDir = path.join(__dirname, 'data');

const cors = require('cors');
app.use(cors({
  origin(origin, callback) {
    // Allow the hospital site when it is served by Express or a local live server.
    if (!origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin is not allowed by CORS'));
  }
}));
const submissionsFile = path.join(dataDir, 'submissions.json');
const patientsFile = path.join(dataDir, 'patients.json');
const tableFile = path.join(dataDir, 'tables.json');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(frontendDir));

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let submissions = [];
let patients = [];
let tables = { submissions: [], patients: [] };

function loadJson(filePath, fallback) {
  if (fs.existsSync(filePath)) {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_error) {
      return fallback;
    }
  }
  return fallback;
}

function saveJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

submissions = loadJson(submissionsFile, []);
patients = loadJson(patientsFile, []);
const loadedTables = loadJson(tableFile, { submissions: [], patients: [] });
tables = { submissions: loadedTables.submissions || [], patients: loadedTables.patients || [] };

function saveSubmissions() {
  saveJson(submissionsFile, submissions);
  tables.submissions = submissions.map((item, index) => ({ id: index + 1, ...item }));
  saveJson(tableFile, tables);
}

function savePatients() {
  saveJson(patientsFile, patients);
  tables.patients = patients.map((item, index) => ({ id: index + 1, ...item }));
  saveJson(tableFile, tables);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, message: 'Backend is running' });
});

app.post('/api/contact', (req, res) => {
  const payload = { type: 'contact', ...req.body, createdAt: new Date().toISOString() };
  submissions.push(payload);
  saveSubmissions();
  res.status(201).json({ ok: true, message: 'Contact message saved successfully', data: payload });
});

app.post('/api/patients', (req, res) => {
  const payload = { type: 'patient', ...req.body, createdAt: new Date().toISOString() };
  submissions.push(payload);
  saveSubmissions();

  if (req.body.type === 'new-patient') {
    if (req.body.userId) {
      const existing = patients.find((patient) => patient.userId === req.body.userId);
      if (existing) {
        return res.status(409).json({ ok: false, message: 'User ID already exists. Choose another.' });
      }
    }

    const newPatient = {
      id: Date.now().toString(36),
      name: req.body.name || '',
      age: req.body.age || '',
      village: req.body.village || '',
      gender: req.body.gender || '',
      district: req.body.district || 'Osmanabad',
      taluka: req.body.taluka || 'Tuljapur',
      pincode: req.body.pincode || '413602',
      email: req.body.email || '',
      phone: req.body.phone || '',
      dob: req.body.dob || '',
      address: req.body.address || '',
      userId: req.body.userId || '',
      password: req.body.password || '',
      createdAt: new Date().toISOString(),
      history: [
        {
          title: 'Account created',
          detail: 'Patient account created successfully',
          createdAt: new Date().toISOString()
        }
      ]
    };

    patients.push(newPatient);
    savePatients();
    return res.status(201).json({ ok: true, message: 'Patient registration saved successfully', patient: newPatient });
  }

  if (req.body.type === 'existing-patient') {
    const patient = patients.find((item) => item.userId === req.body.userId && item.password === req.body.password);
    if (!patient) {
      return res.status(401).json({ ok: false, message: 'Invalid username or password' });
    }

    patient.history = patient.history || [];
    patient.history.push({
      title: 'Login successful',
      detail: 'Patient logged in successfully',
      createdAt: new Date().toISOString()
    });
    savePatients();

    return res.status(200).json({ ok: true, message: 'Login successful', patient });
  }

  res.status(400).json({ ok: false, message: 'Invalid patient request' });
});

app.post('/api/doctors/login', (req, res) => {
  const payload = { type: 'doctor-login', ...req.body, createdAt: new Date().toISOString() };
  submissions.push(payload);
  saveSubmissions();
  res.status(201).json({ ok: true, message: 'Doctor login request recorded', data: payload });
});

app.get('/api/submissions', (_req, res) => {
  res.json({ ok: true, count: submissions.length, submissions: tables.submissions });
});

app.get('/api/patients', (_req, res) => {
  res.json({ ok: true, count: patients.length, patients: tables.patients });
});

app.delete('/api/patients/:id', (req, res) => {
  const patientId = req.params.id;
  const initialLength = patients.length;
  patients = patients.filter((patient) => patient.id !== patientId);

  if (patients.length === initialLength) {
    return res.status(404).json({ ok: false, message: 'Patient not found' });
  }

  savePatients();
  return res.json({ ok: true, message: 'Patient deleted successfully' });
});

app.get('/api/tables', (_req, res) => {
  res.json({ ok: true, tables });
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
