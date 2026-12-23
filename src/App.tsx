/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom';
import { AppProvider, useApp, type UserRole } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { PatientDashboard } from './pages/PatientDashboard';
import { HealthWorkerDashboard } from './pages/HealthWorkerDashboard';
import { DoctorDashboard } from './pages/DoctorDashboard';
import { ConsultationRoomPage } from './pages/ConsultationRoomPage';

const ProtectedRoute: React.FC<{
  allowedRoles: UserRole[];
  loginPath: string;
  children: React.ReactNode;
}> = ({ allowedRoles, loginPath, children }) => {
  const { auth, authLoading } = useApp();

  if (authLoading) {
    return (
      <div className="min-h-screen bg-white text-[#101114] flex items-center justify-center p-6">
        <p className="text-[14px] text-[#727780]">Restoring your Aarogya session...</p>
      </div>
    );
  }

  if (!auth.user) {
    return <Navigate to={loginPath} replace />;
  }

  if (!allowedRoles.includes(auth.user.role)) {
    const homeMap: Record<UserRole, string> = {
      patient: '/patient',
      health_worker: '/health-worker',
      doctor: '/doctor',
    };
    return (
      <div className="min-h-screen bg-white text-[#101114] flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-[#E5E7EB] rounded-2xl p-8 space-y-4 text-center">
          <h1 className="text-[20px] font-bold">Portal Access Restricted</h1>
          <p className="text-[14px] text-[#727780]">
            You are signed in as <strong>{auth.user.role.replace('_', ' ')}</strong>. Switch to your authorized portal or sign out first.
          </p>
          <div className="flex justify-center gap-3 pt-2">
            <Link
              to={homeMap[auth.user.role as UserRole]}
              className="rounded-full bg-[#101114] text-white px-5 py-2.5 text-[13px] font-medium"
            >
              Open My Portal
            </Link>
            <Link to="/" className="rounded-full border border-[#E5E7EB] px-5 py-2.5 text-[13px] font-medium">
              Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const AppRoutes: React.FC = () => {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />

      {/* Explicit visible registration and login routes for all 3 roles */}
      <Route path="/patient/register" element={<AuthPage role="patient" mode="register" />} />
      <Route path="/patient/login" element={<AuthPage role="patient" mode="login" />} />
      <Route path="/health-worker/register" element={<AuthPage role="health_worker" mode="register" />} />
      <Route path="/health-worker/login" element={<AuthPage role="health_worker" mode="login" />} />
      <Route path="/doctor/register" element={<AuthPage role="doctor" mode="register" />} />
      <Route path="/doctor/login" element={<AuthPage role="doctor" mode="login" />} />

      {/* Patient Portal */}
      <Route
        path="/patient"
        element={
          <ProtectedRoute allowedRoles={['patient']} loginPath="/patient/login">
            <PatientDashboard initialTab="home" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/patient/consult"
        element={
          <ProtectedRoute allowedRoles={['patient']} loginPath="/patient/login">
            <PatientDashboard initialTab="consult" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/patient/history"
        element={
          <ProtectedRoute allowedRoles={['patient']} loginPath="/patient/login">
            <PatientDashboard initialTab="history" />
          </ProtectedRoute>
        }
      />
      <Route
        path="/patient/prescriptions"
        element={
          <ProtectedRoute allowedRoles={['patient']} loginPath="/patient/login">
            <PatientDashboard initialTab="prescriptions" />
          </ProtectedRoute>
        }
      />

      {/* ASHA Health Worker Portal */}
      <Route
        path="/health-worker"
        element={
          <ProtectedRoute allowedRoles={['health_worker']} loginPath="/health-worker/login">
            <HealthWorkerDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/health-worker/patient/:patientId"
        element={
          <ProtectedRoute allowedRoles={['health_worker']} loginPath="/health-worker/login">
            <HealthWorkerDashboard />
          </ProtectedRoute>
        }
      />

      {/* Doctor Portal */}
      <Route
        path="/doctor"
        element={
          <ProtectedRoute allowedRoles={['doctor']} loginPath="/doctor/login">
            <DoctorDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/doctor/requests"
        element={
          <ProtectedRoute allowedRoles={['doctor']} loginPath="/doctor/login">
            <DoctorDashboard />
          </ProtectedRoute>
        }
      />

      {/* Live WebRTC Consultation Room */}
      <Route
        path="/consultation/:id"
        element={
          <ProtectedRoute allowedRoles={['patient', 'health_worker', 'doctor']} loginPath="/">
            <ConsultationRoomPage />
          </ProtectedRoute>
        }
      />

      {/* Safe Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
