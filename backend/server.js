require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const cors = require('cors');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const PORT = process.env.PORT || 3000;

const frontendDir = path.join(__dirname, '..', 'frontend');
const dataDir = path.join(__dirname, 'data');

// ===============================
// SUPABASE CONNECTION
// ===============================
//
// IMPORTANT:
// SUPABASE_SERVICE_ROLE_KEY must ONLY be stored in .env.
// NEVER put this key inside index.html or frontend JavaScript.
//

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY;

if (!supabaseUrl) {
  console.error('ERROR: SUPABASE_URL is missing from .env');
  process.exit(1);
}

if (!supabaseKey) {
  console.error(
    'ERROR: SUPABASE_SERVICE_ROLE_KEY or SUPABASE_KEY is missing from .env'
  );
  process.exit(1);
}

const supabase = createClient(
  supabaseUrl,
  supabaseKey
);

console.log('Supabase client initialized.');

// ===============================
// MIDDLEWARE
// ===============================

app.use(cors({
  origin(origin, callback) {
    if (
      !origin ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    ) {
      return callback(null, true);
    }

    return callback(new Error('Origin is not allowed by CORS'));
  }
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(frontendDir));

// ===============================
// LOCAL JSON STORAGE
// ===============================

const submissionsFile = path.join(dataDir, 'submissions.json');
const patientsFile = path.join(dataDir, 'patients.json');
const tableFile = path.join(dataDir, 'tables.json');

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let submissions = [];
let patients = [];

function loadJson(filePath, fallback) {
  if (fs.existsSync(filePath)) {
    try {
      return JSON.parse(
        fs.readFileSync(filePath, 'utf8')
      );
    } catch (error) {
      console.error(
        `Could not read ${filePath}:`,
        error.message
      );

      return fallback;
    }
  }

  return fallback;
}

function saveJson(filePath, data) {
  fs.writeFileSync(
    filePath,
    JSON.stringify(data, null, 2)
  );
}

submissions = loadJson(
  submissionsFile,
  []
);

patients = loadJson(
  patientsFile,
  loadJson(
    tableFile,
    { patients: [] }
  ).patients || []
);

function saveSubmissions() {
  saveJson(
    submissionsFile,
    submissions
  );
}

function savePatients() {
  saveJson(
    patientsFile,
    patients
  );
}

// ===============================
// HEALTH CHECK
// ===============================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    message: 'Backend is running',
    supabaseConfigured: Boolean(
      supabaseUrl && supabaseKey
    )
  });
});

// ===============================
// CONTACT
// ===============================

app.post('/api/contact', (req, res) => {
  const payload = {
    type: 'contact',
    ...req.body,
    createdAt: new Date().toISOString()
  };

  submissions.push(payload);
  saveSubmissions();

  res.status(201).json({
    ok: true,
    message: 'Contact message saved successfully',
    data: payload
  });
});

// ===============================
// OPD PATIENT REGISTRATION
// ===============================

app.post('/api/patients', async (req, res) => {
  let newPatient;

  try {
    if (req.body.type !== 'new-patient') {
      return res.status(400).json({
        ok: false,
        message: 'Invalid patient request'
      });
    }

    const {
      name,
      age,
      gender
    } = req.body;

    // Basic validation
    if (!name || !age || !gender) {
      return res.status(400).json({
        ok: false,
        message: 'Name, age and gender are required.'
      });
    }

    const numericAge = Number(age);

    if (
      !Number.isFinite(numericAge) ||
      numericAge < 0
    ) {
      return res.status(400).json({
        ok: false,
        message: 'Please enter a valid age.'
      });
    }

    const createdAt = new Date().toISOString();

    const localId =
      Date.now().toString(36);

    const patientId =
      `OPD-${Date.now().toString().slice(-8)}`;

    // Complete local patient record
    newPatient = {
      id: localId,
      patient_id: patientId,
      name: String(name).trim(),
      age: numericAge,
      village: String(
        req.body.village || ''
      ).trim(),
      gender: String(gender).trim(),
      district: String(
        req.body.district || 'Osmanabad'
      ).trim(),
      taluka: String(
        req.body.taluka || 'Tuljapur'
      ).trim(),
      pincode: String(
        req.body.pincode || '413602'
      ).trim(),
      createdAt,
      supabaseSynced: false
    };

    // ===============================
    // SAVE TO LOCAL BACKEND
    // ===============================

    patients.unshift(newPatient);
    savePatients();

    // ===============================
    // SAVE TO SUPABASE
    // ===============================

    console.log(
      `Saving patient ${patientId} to Supabase...`
    );

    const {
      data,
      error
    } = await supabase
      .from('patients')
      .insert([
        {
          patient_id: patientId,
          name: newPatient.name,
          age: newPatient.age,
          gender: newPatient.gender
        }
      ])
      .select()
      .single();

    // ===============================
    // SUPABASE ERROR
    // ===============================

    if (error) {
      console.error(
        'Supabase insert error:',
        error
      );

      return res.status(500).json({
        ok: false,
        message:
          'Patient was saved locally, but could not be saved to Supabase.',
        error: error.message,
        code: error.code
      });
    }

    // ===============================
    // SUPABASE SUCCESS
    // ===============================

    newPatient.supabaseSynced = true;
    newPatient.supabaseId = data.id;

    savePatients();

    console.log(
      `Patient ${patientId} successfully saved to Supabase.`
    );

    return res.status(201).json({
      ok: true,
      message:
        'Patient registration saved successfully.',
      patient: newPatient,
      supabase: {
        synced: true,
        id: data.id
      }
    });

  } catch (error) {
    console.error(
      'Patient registration error:',
      error
    );

    return res.status(500).json({
      ok: false,
      message:
        'Server error while saving patient.',
      error: error.message
    });
  }
});

// ===============================
// DOCTOR LOGIN
// ===============================

app.post('/api/doctors/login', (req, res) => {
  const payload = {
    type: 'doctor-login',
    ...req.body,
    createdAt: new Date().toISOString()
  };

  submissions.push(payload);
  saveSubmissions();

  res.status(201).json({
    ok: true,
    message: 'Doctor login request recorded',
    data: payload
  });
});

// ===============================
// SUBMISSIONS
// ===============================

app.get('/api/submissions', (_req, res) => {
  res.json({
    ok: true,
    count: submissions.length,
    submissions
  });
});

// ===============================
// GET PATIENTS FROM BACKEND
// ===============================

app.get('/api/patients', (_req, res) => {
  res.json({
    ok: true,
    count: patients.length,
    patients
  });
});

// ===============================
// DELETE PATIENT
// ===============================

app.delete(
  '/api/patients/:id',
  async (req, res) => {
    try {
      const patientId = req.params.id;

      const patientIndex =
        patients.findIndex(
          (patient) =>
            patient.id === patientId
        );

      if (patientIndex === -1) {
        return res.status(404).json({
          ok: false,
          message: 'Patient not found.'
        });
      }

      const [patient] =
        patients.splice(
          patientIndex,
          1
        );

      savePatients();

      // If patient was never synced to Supabase,
      // there is nothing to delete there.
      if (!patient.supabaseId) {
        return res.json({
          ok: true,
          message:
            'Patient deleted from the backend.'
        });
      }

      // Delete from Supabase
      const {
        error
      } = await supabase
        .from('patients')
        .delete()
        .eq(
          'id',
          patient.supabaseId
        );

      if (error) {
        console.error(
          'Supabase delete error:',
          error
        );

        return res.status(500).json({
          ok: false,
          message:
            'Patient was removed locally, but Supabase deletion failed.',
          error: error.message
        });
      }

      return res.json({
        ok: true,
        message:
          'Patient deleted successfully.'
      });

    } catch (error) {
      console.error(
        'Patient delete error:',
        error
      );

      return res.status(500).json({
        ok: false,
        message:
          'Server error while deleting patient.',
        error: error.message
      });
    }
  }
);

// ===============================
// HOME PAGE
// ===============================

app.get('/', (_req, res) => {
  res.sendFile(
    path.join(
      frontendDir,
      'index.html'
    )
  );
});

// ===============================
// START SERVER
// ===============================

const server = app.listen(
  PORT,
  () => {
    console.log(
      `Server running at http://localhost:${PORT}`
    );
  }
);

server.on(
  'error',
  (error) => {
    if (
      error.code === 'EADDRINUSE'
    ) {
      console.error(
        `Port ${PORT} is already in use. Stop the other backend process, then run: node server.js`
      );

      process.exit(1);
    }

    console.error(
      'Unable to start the backend:',
      error.message
    );

    process.exit(1);
  }
);