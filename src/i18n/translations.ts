export type Lang = 'en' | 'te';

export const ASSETS = {
  heroDoctor: '/src/assets/images/hero_rural_doctor_1797924371739.jpg',
  rolePatient: '/src/assets/images/role_patient_card_1797924373834.jpg',
  roleAsha: '/src/assets/images/role_asha_card_1797924375162.jpg',
  roleDoctor: '/src/assets/images/role_doctor_card_1797924374649.jpg',
  authScene: '/src/assets/images/auth_healthcare_scene_1797924374759.jpg',
} as const;

export const translations = {
  en: {
    brand: 'Aarogya',
    nav: {
      patient: 'Patient',
      healthWorker: 'Health Worker',
      doctor: 'Doctor',
      switchLang: 'తెలుగు',
    },
    hero: {
      titleLine1: 'Healthcare,',
      titleAccent: 'closer to home.',
      subtitle:
        'Connect with doctors in Telugu or English, independently or with the support of your local ASHA worker.',
      primaryCta: 'Consult a Doctor',
      secondaryCta: 'How It Works',
    },
    roles: {
      eyebrow: 'PORTALS',
      headingMain: 'Three roles.',
      headingAccent: 'One connected system.',
      patientTitle: 'Patient',
      patientDesc: 'Book consultations and manage your health records.',
      patientCta: 'Enter Patient Portal',
      ashaTitle: 'Health Worker',
      ashaDesc: 'Register patients and assist rural communities.',
      ashaCta: 'Enter Health Worker Portal',
      doctorTitle: 'Doctor',
      doctorDesc: 'Manage consultations and provide medical care.',
      doctorCta: 'Enter Doctor Portal',
    },
    howItWorks: {
      eyebrow: 'HOW IT WORKS',
      stickyTitle: 'step by step',
      steps: [
        {
          num: '01.',
          title: 'Describe symptoms in your language',
          desc: 'Speak or type in Telugu or English — on your own phone or with your local ASHA health worker.',
        },
        {
          num: '02.',
          title: 'Structured intake & doctor matching',
          desc: 'Symptoms are organized for clinical review, flagging urgent warning signs and matching available specialties.',
        },
        {
          num: '03.',
          title: 'Online video or audio-only consultation',
          desc: 'Join a private appointment room designed to stay reliable even on low-bandwidth village connections.',
        },
        {
          num: '04.',
          title: 'Digital prescriptions & follow-up reminders',
          desc: 'Receive doctor-approved prescriptions as downloadable PDFs with scheduled reminders for recovery checks.',
        },
      ],
    },
    features: {
      eyebrow: 'CAPABILITIES',
      headingMain: 'Accessible.',
      headingAccent: 'Private. Bilingual.',
      items: [
        {
          title: 'Accessible Healthcare',
          desc: 'Patients without smartphones can be registered with a unique Patient ID by their trusted ASHA worker.',
        },
        {
          title: 'Telugu & English Voice Support',
          desc: 'Record symptoms using te-IN or en-IN speech recognition with editable live transcription and text fallback.',
        },
        {
          title: 'Digital Medical Records',
          desc: 'Store blood tests, ECGs, X-rays, and outside prescriptions safely and attach them to consultations.',
        },
        {
          title: 'Online Consultations',
          desc: 'Appointment-specific WebRTC rooms with audio-only fallback and optional consent-based note drafting.',
        },
        {
          title: 'Follow-up Reminders',
          desc: 'When a doctor schedules a check-in days later, reminders automatically alert the patient or ASHA worker.',
        },
        {
          title: 'Priority Triage Queue',
          desc: 'Potential emergency flags surface first for immediate doctor review with full clinical override control.',
        },
      ],
    },
    faq: {
      eyebrow: 'QUESTIONS',
      headingMain: 'Frequently asked',
      headingAccent: 'questions.',
      items: [
        {
          q: 'Do patients need a smartphone to use Aarogya?',
          a: 'No. Local ASHA health workers can register patients using only name, age, and address, generating a unique Patient ID (such as AR-10001) and assisting throughout consultations.',
        },
        {
          q: 'Does the AI diagnose illnesses or prescribe medicine?',
          a: 'No. AI only organizes symptoms, identifies language, suggests relevant specialties, and flags potential urgency for routing. Every diagnosis, summary, and prescription is reviewed and approved by a licensed doctor.',
        },
        {
          q: 'How does Telugu voice input work?',
          a: 'During symptom intake, choose Telugu (te-IN) or English (en-IN) and tap the microphone to transcribe speech live. If your browser does not support voice capture, text input is always available.',
        },
        {
          q: 'What happens if a consultation request is declined?',
          a: 'You receive an immediate notification with a Rebook button. Your entered symptoms and attached reports stay preserved so you can pick another available doctor without starting over.',
        },
      ],
    },
    footer: {
      cta: 'Ready to consult?',
      sub: 'Choose your portal to connect across rural homes, ASHA workers, and doctors.',
      copy: '© 2026 Aarogya — Intelligent Rural Telemedicine Platform',
      note: 'For medical emergencies, always contact 108 or visit the nearest hospital immediately.',
    },
    auth: {
      backHome: 'Back to Home',
      fullName: 'Full Name',
      mobileNumber: 'Mobile Number (+91)',
      emailOptional: 'Email Address (Optional)',
      emailRequired: 'Email Address',
      sendOtp: 'Send OTP',
      verifyOtp: 'Verify and Continue',
      resendOtp: 'Resend OTP',
      changeNumber: 'Change Mobile Number',
      otpHeading: 'Enter 6-digit OTP',
      otpSubtitle: 'We generated a one-time verification code for',
      devOtpLabel: 'Demo OTP',
      switchToLogin: 'Already registered? Sign in',
      switchToRegister: 'New here? Create an account',
      noPasswordNote: 'No password required. Sign in securely with your mobile number and OTP.',
    },
    common: {
      logout: 'Logout',
      save: 'Save',
      cancel: 'Cancel',
      loading: 'Loading...',
      retry: 'Retry',
      empty: 'No records yet.',
      search: 'Search',
      viewDetails: 'View Details',
      accept: 'Accept',
      reject: 'Reject',
      rebook: 'Rebook Consultation',
      joinCall: 'Join Consultation',
      downloadPdf: 'Download PDF',
      loadSample: 'Load Sample Hackathon Doctors',
      offlineWarning: 'You appear to be offline. Some actions require a network connection.',
    },
  },
  te: {
    brand: 'ఆరోగ్య',
    nav: {
      patient: 'రోగి',
      healthWorker: 'ఆశా కార్యకర్త',
      doctor: 'వైద్యులు',
      switchLang: 'English',
    },
    hero: {
      titleLine1: 'వైద్య సేవలు,',
      titleAccent: 'ఇంటికే దగ్గరగా.',
      subtitle:
        'తెలుగు లేదా ఇంగ్లీష్‌లో వైద్యులతో సంప్రదించండి — స్వయంగా లేదా మీ స్థానిక ఆశా కార్యకర్త సహాయంతో.',
      primaryCta: 'వైద్యుడిని సంప్రదించండి',
      secondaryCta: 'ఎలా పనిచేస్తుంది',
    },
    roles: {
      eyebrow: 'పోర్టల్స్',
      headingMain: 'మూడు పాత్రలు.',
      headingAccent: 'ఒకే అనుసంధానిత వ్యవస్థ.',
      patientTitle: 'రోగి',
      patientDesc: 'సంప్రదింపులను బుక్ చేయండి మరియు మీ ఆరోగ్య రికార్డులను నిర్వహించండి.',
      patientCta: 'రోగి పోర్టల్ తెరవండి',
      ashaTitle: 'ఆశా కార్యకర్త',
      ashaDesc: 'రోగులను నమోదు చేయండి మరియు గ్రామీణ కుటుంబాలకు సహాయపడండి.',
      ashaCta: 'ఆశా పోర్టల్ తెరవండి',
      doctorTitle: 'వైద్యులు',
      doctorDesc: 'సంప్రదింపులను నిర్వహించి వైద్య సేవలను అందించండి.',
      doctorCta: 'డాక్టర్ పోర్టల్ తెరవండి',
    },
    howItWorks: {
      eyebrow: 'ఎలా పనిచేస్తుంది',
      stickyTitle: 'దశల వారీగా',
      steps: [
        {
          num: '01.',
          title: 'మీ భాషలో లక్షణాలను తెలియజేయండి',
          desc: 'తెలుగు లేదా ఇంగ్లీష్‌లో మాట్లాడండి లేదా టైప్ చేయండి — మీ ఫోన్‌లో లేదా ఆశా కార్యకర్త సహాయంతో.',
        },
        {
          num: '02.',
          title: 'లక్షణాల విశ్లేషణ & వైద్యుల ఎంపిక',
          desc: 'అత్యవసర సంకేతాలను గుర్తించి, సరైన స్పెషాలిటీ వైద్యులతో అనుసంధానం చేస్తుంది.',
        },
        {
          num: '03.',
          title: 'ఆన్‌లైన్ వీడియో లేదా ఆడియో సంప్రదింపు',
          desc: 'తక్కువ ఇంటర్నెట్ ఉన్న గ్రామీణ ప్రాంతాల్లో కూడా ఆడియో-ఓన్లీ సదుపాయంతో సులభంగా మాట్లాడండి.',
        },
        {
          num: '04.',
          title: 'డిజిటల్ ప్రిస్క్రిప్షన్ & ఫాలో-అప్ రిమైండర్లు',
          desc: 'వైద్యులు ఆమోదించిన ప్రిస్క్రిప్షన్ PDFగా డౌన్‌లోడ్ చేసుకోండి మరియు ఫాలో-అప్ రిమైండర్లు పొందండి.',
        },
      ],
    },
    features: {
      eyebrow: 'సదుపాయాలు',
      headingMain: 'అందరికీ అందుబాటులో.',
      headingAccent: 'సురక్షితం. ద్విభాషా సేవలు.',
      items: [
        {
          title: 'అందరికీ వైద్యం',
          desc: 'స్మార్ట్‌ఫోన్ లేని రోగులను ఆశా కార్యకర్తలు ప్రత్యేక Patient ID తో నమోదు చేయగలరు.',
        },
        {
          title: 'తెలుగు & ఇంగ్లీష్ వాయిస్ సపోర్ట్',
          desc: 'te-IN లేదా en-IN స్పీచ్ రికగ్నిషన్‌తో మాట్లాడి లక్షణాలను నమోదు చేయవచ్చు.',
        },
        {
          title: 'డిజిటల్ ఆరోగ్య రికార్డులు',
          desc: 'రక్త పరీక్షలు, ECG, X-ray మరియు పాత ప్రిస్క్రిప్షన్లను సురక్షితంగా భద్రపరచండి.',
        },
        {
          title: 'ఆన్‌లైన్ సంప్రదింపులు',
          desc: 'ప్రత్యేక వీడియో గది, తక్కువ బ్యాండ్‌విడ్త్ కోసం ఆడియో-ఓన్లీ మరియు అనుమతితో నోట్స్.',
        },
        {
          title: 'ఫాలో-అప్ రిమైండర్లు',
          desc: 'డాక్టర్ సూచించిన తేదీన రోగి లేదా ఆశా కార్యకర్తకు ఆటోమేటిక్‌గా గుర్తు చేస్తుంది.',
        },
        {
          title: 'ప్రాధాన్యతా క్యూ',
          desc: 'అత్యవసర లక్షణాలు ఉన్న అభ్యర్థనలు డాక్టర్ స్క్రీన్‌లో మొదట కనిపిస్తాయి.',
        },
      ],
    },
    faq: {
      eyebrow: 'ప్రశ్నలు',
      headingMain: 'తరచుగా అడిగే',
      headingAccent: 'ప్రశ్నలు.',
      items: [
        {
          q: 'రోగులకు స్మార్ట్‌ఫోన్ తప్పనిసరా?',
          a: 'కాదు. స్థానిక ఆశా కార్యకర్తలు కేవలం పేరు, వయస్సు, చిరునామాతో ప్రత్యేక Patient ID (AR-10001 వంటిది) సృష్టించి సహాయపడగలరు.',
        },
        {
          q: 'AI వ్యాధులను నిర్ధారిస్తుందా లేదా మందులు రాస్తుందా?',
          a: 'కాదు. AI కేవలం లక్షణాలను క్రమబద్ధీకరించి, సరైన విభాగాన్ని సూచిస్తుంది. ప్రతి నిర్ధారణ మరియు ప్రిస్క్రిప్షన్ లైసెన్స్ పొందిన వైద్యుల ద్వారానే ఆమోదించబడుతుంది.',
        },
        {
          q: 'తెలుగు వాయిస్ ఇన్‌పుట్ ఎలా పనిచేస్తుంది?',
          a: 'లక్షణాలను నమోదు చేసేటప్పుడు తెలుగు (te-IN) ఎంచుకుని మైక్రోఫోన్ బటన్ నొక్కండి. మైక్ సపోర్ట్ లేకపోతే టెక్స్ట్ ద్వారా రాయవచ్చు.',
        },
        {
          q: 'వైద్యుడు అభ్యర్థనను తిరస్కరిస్తే ఏమవుతుంది?',
          a: 'మీకు వెంటనే నోటిఫికేషన్ వస్తుంది. మీ లక్షణాలు మరియు రిపోర్టులు భద్రంగా ఉంటాయి, మరొక వైద్యుడిని సులభంగా ఎంచుకోవచ్చు.',
        },
      ],
    },
    footer: {
      cta: 'సంప్రదించడానికి సిద్ధంగా ఉన్నారా?',
      sub: 'గ్రామీణ కుటుంబాలు, ఆశా కార్యకర్తలు మరియు వైద్యులను కలిపే వేదిక.',
      copy: '© 2026 ఆరోగ్య — ఇంటెలిజెంట్ రూరల్ టెలిమెడిసిన్ ప్లాట్‌ఫారమ్',
      note: 'అత్యవసర వైద్య పరిస్థితుల్లో వెంటనే 108కు కాల్ చేయండి లేదా సమీప ఆసుపత్రిని సందర్శించండి.',
    },
    auth: {
      backHome: 'హోమ్‌కు తిరిగి వెళ్ళండి',
      fullName: 'పూర్తి పేరు',
      mobileNumber: 'మొబైల్ నంబర్ (+91)',
      emailOptional: 'ఇమెయిల్ (ఐచ్ఛికం)',
      emailRequired: 'ఇమెయిల్ చిరునామా',
      sendOtp: 'OTP పంపండి',
      verifyOtp: 'నిర్ధారించి కొనసాగండి',
      resendOtp: 'OTP మళ్ళీ పంపండి',
      changeNumber: 'మొబైల్ నంబర్ మార్చండి',
      otpHeading: '6 అంకెల OTP నమోదు చేయండి',
      otpSubtitle: 'ఈ నంబర్‌కు కోడ్ రూపొందించబడింది',
      devOtpLabel: 'డెమో OTP',
      switchToLogin: 'ఇప్పటికే ఖాతా ఉందా? లాగిన్ అవ్వండి',
      switchToRegister: 'కొత్తగా వచ్చారా? నమోదు చేసుకోండి',
      noPasswordNote: 'పాస్‌వర్డ్ అవసరం లేదు. మొబైల్ నంబర్ మరియు OTP తో సురక్షితంగా లాగిన్ అవ్వండి.',
    },
    common: {
      logout: 'లాగ్ అవుట్',
      save: 'సేవ్ చేయండి',
      cancel: 'రద్దు',
      loading: 'లోడ్ అవుతోంది...',
      retry: 'మళ్ళీ ప్రయత్నించండి',
      empty: 'ఇంకా రికార్డులు లేవు.',
      search: 'వెతకండి',
      viewDetails: 'వివరాలు చూడండి',
      accept: 'అంగీకరించండి',
      reject: 'తిరస్కరించండి',
      rebook: 'మళ్ళీ బుక్ చేయండి',
      joinCall: 'సంప్రదింపులో చేరండి',
      downloadPdf: 'PDF డౌన్‌లోడ్',
      loadSample: 'శాంపిల్ హ్యాకథాన్ డాక్టర్లను లోడ్ చేయండి',
      offlineWarning: 'మీరు ఆఫ్‌లైన్‌లో ఉన్నట్లు కనిపిస్తోంది.',
    },
  },
} as const;
