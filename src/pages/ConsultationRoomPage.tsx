import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Mic,
  MicOff,
  Video,
  VideoOff,
  PhoneOff,
  Wifi,
  Sparkles,
  Loader2,
  CheckCircle2,
  Radio,
  RefreshCw,
  Send,
  Lock,
  CreditCard,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  limit,
  orderBy,
} from 'firebase/firestore';
import { apiFetch } from '../lib/api';
import { useApp } from '../context/AppContext';
import { db as firestoreDb } from '../lib/firebase';
import { ensureFirestoreRoom } from '../lib/firestoreApi';
import { StatusText, PriorityText, PaymentStatusText } from '../components/StatusText';
import { SimulatedPaymentModal } from '../components/SimulatedPaymentModal';
import { formatSlotTime12h } from '../utils/triage';
import { formatInrFee, needsConsultationPayment, normalizeConsultationFee } from '../utils/op';

type ConnState = 'idle' | 'connecting' | 'waiting' | 'connected' | 'reconnecting';

function makeClientId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

export const ConsultationRoomPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { auth, sendWsMessage, lastWsEvent, notify } = useApp();

  const [detail, setDetail] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payModalOpen, setPayModalOpen] = useState(false);

  // WebRTC & Media state
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [audioOnly, setAudioOnly] = useState(false);
  const [connState, setConnState] = useState<ConnState>('idle');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [peerPresent, setPeerPresent] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const processedCandidateIdsRef = useRef<Set<string>>(new Set());
  const lastRemoteOfferSdpRef = useRef<string>('');
  const lastRemoteAnswerSdpRef = useRef<string>('');
  const lastSentOfferRef = useRef<boolean>(false);
  const iceRestartCountRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const unsubsRef = useRef<Array<() => void>>([]);
  const roomIdRef = useRef<string | null>(null);
  const joinedRef = useRef<boolean>(false);
  const modeRef = useRef<'firebase' | 'otp'>('otp');
  const roleRef = useRef<string>('patient');
  const uidRef = useRef<string>('');

  // Consent-based transcription
  const [consentPromptOpen, setConsentPromptOpen] = useState(false);
  const [consentGranted, setConsentGranted] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [transSpeechLang, setTransSpeechLang] = useState<'te-IN' | 'en-IN'>('te-IN');
  const recRef = useRef<any>(null);
  const seenTranscriptIdsRef = useRef<Set<string>>(new Set());

  // Post-call AI Summary
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState<any | null>(null);

  // Real-time consultationMessages chat
  const [messages, setMessages] = useState<any[]>([]);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);

  const isDoctor = auth.user?.role === 'doctor';
  const isFirebase = auth.provider === 'firebase';
  const hasTurnConfigured = Boolean(import.meta.env.VITE_TURN_URL);

  useEffect(() => {
    modeRef.current = isFirebase ? 'firebase' : 'otp';
    roleRef.current = auth.user?.role || 'patient';
    uidRef.current = auth.user?.id || '';
  }, [isFirebase, auth.user?.role, auth.user?.id]);

  const backPath =
    auth.user?.role === 'doctor'
      ? '/doctor'
      : auth.user?.role === 'health_worker'
      ? '/health-worker'
      : '/patient';

  const loadDetail = useCallback(() => {
    if (!id) return;
    setLoading(true);
    apiFetch(`/api/consultations/${id}`)
      .then((res) => {
        setDetail(res);
        setError(null);
        if (res.summary) setSummaryDraft(res.summary);
        if (res.room?.id) roomIdRef.current = res.room.id;
      })
      .catch((err) => setError(err?.message || 'Unable to load consultation.'))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  // Real-time consultationMessages listener (Firestore primary)
  useEffect(() => {
    if (!id || !isFirebase || !firestoreDb || !auth.user?.id) return;
    const roleField =
      auth.user.role === 'doctor' ? 'doctorId' : auth.user.role === 'health_worker' ? 'workerId' : 'ownerUid';
    const q = query(
      collection(firestoreDb, 'consultationMessages'),
      where('consultationId', '==', id),
      where(roleField, '==', auth.user.id),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              ...raw,
              createdAt:
                raw.createdAt && typeof raw.createdAt.toDate === 'function'
                  ? raw.createdAt.toDate().toISOString()
                  : raw.createdAt,
            };
          })
          .sort((a: any, b: any) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
        setMessages(items);
      },
      () => {}
    );
    return () => unsub();
  }, [id, isFirebase, auth.user?.id, auth.user?.role]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !messageText.trim()) return;
    setSendingMessage(true);
    try {
      await apiFetch(`/api/consultations/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text: messageText.trim() }),
      });
      setMessageText('');
    } catch (err: any) {
      notify(err?.message || 'Could not send message.', 'error');
    } finally {
      setSendingMessage(false);
    }
  };

  // Call timer
  useEffect(() => {
    if (connState !== 'waiting' && connState !== 'connected' && connState !== 'reconnecting') return;
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [connState]);

  const getIceServers = (): RTCIceServer[] => {
    const servers: RTCIceServer[] = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    const turnUrl = import.meta.env.VITE_TURN_URL;
    if (turnUrl) {
      servers.push({
        urls: turnUrl,
        username: import.meta.env.VITE_TURN_USERNAME || undefined,
        credential: import.meta.env.VITE_TURN_CREDENTIAL || undefined,
      });
    }
    return servers;
  };

  const getPresenceField = (role: string): 'doctorOnline' | 'workerOnline' | 'patientOnline' => {
    if (role === 'doctor') return 'doctorOnline';
    if (role === 'health_worker') return 'workerOnline';
    return 'patientOnline';
  };

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription) return;
    const queued = pendingIceRef.current.splice(0, pendingIceRef.current.length);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale or incompatible candidate
      }
    }
  }, []);

  const addRemoteIceCandidate = useCallback(
    async (pc: RTCPeerConnection, candidate: RTCIceCandidateInit) => {
      if (!pc.remoteDescription) {
        pendingIceRef.current.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore malformed/stale candidate
      }
    },
    []
  );

  const sendOfferSignal = useCallback(
    async (pc: RTCPeerConnection, roomId: string, iceRestart = false) => {
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
          iceRestart,
        });
        await pc.setLocalDescription(offer);
        const sdpPayload = { type: offer.type, sdp: offer.sdp || '' };
        lastSentOfferRef.current = true;

        if (modeRef.current === 'firebase' && firestoreDb && uidRef.current) {
          await updateDoc(doc(firestoreDb, 'videoRooms', roomId), {
            offer: sdpPayload,
            offerBy: uidRef.current,
            status: 'active',
            updatedAt: serverTimestamp(),
          });
        } else {
          sendWsMessage({ event: 'webrtc:offer', roomId, payload: sdpPayload });
        }
      } catch {
        // Retry handled by ICE state listener
      }
    },
    [sendWsMessage]
  );

  const sendAnswerSignal = useCallback(
    async (pc: RTCPeerConnection, roomId: string, offer: RTCSessionDescriptionInit) => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const sdpPayload = { type: answer.type, sdp: answer.sdp || '' };

        if (modeRef.current === 'firebase' && firestoreDb && uidRef.current) {
          await updateDoc(doc(firestoreDb, 'videoRooms', roomId), {
            answer: sdpPayload,
            answerBy: uidRef.current,
            status: 'active',
            updatedAt: serverTimestamp(),
          });
        } else {
          sendWsMessage({ event: 'webrtc:answer', roomId, payload: sdpPayload });
        }
      } catch {
        // Handled silently; peer can re-offer
      }
    },
    [flushPendingIce, sendWsMessage]
  );

  const cleanupMedia = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    unsubsRef.current.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
    unsubsRef.current = [];

    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    }

    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((tr) => tr.stop());
      localStreamRef.current = null;
    }

    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }

    const activeRoomId = roomIdRef.current;
    if (joinedRef.current && activeRoomId) {
      if (modeRef.current === 'firebase' && firestoreDb && uidRef.current) {
        const presenceKey = getPresenceField(roleRef.current);
        updateDoc(doc(firestoreDb, 'videoRooms', activeRoomId), {
          [presenceKey]: false,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else {
        sendWsMessage({ event: 'room:leave', roomId: activeRoomId });
      }
    }

    joinedRef.current = false;
    pendingIceRef.current = [];
    processedCandidateIdsRef.current.clear();
    lastRemoteOfferSdpRef.current = '';
    lastRemoteAnswerSdpRef.current = '';
    lastSentOfferRef.current = false;
    iceRestartCountRef.current = 0;

    setPeerPresent(false);
    setTranscribing(false);
    setConnState('idle');
  }, [sendWsMessage]);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  const sendPatientJoinedNotification = useCallback(async (consultation: any) => {
    if (!firestoreDb || !uidRef.current || roleRef.current === 'doctor') return;
    if (!consultation?.doctorId) return;
    try {
      const nid = makeClientId('ntf');
      await setDoc(doc(firestoreDb, 'notifications', nid), {
        id: nid,
        recipientId: consultation.doctorId,
        senderUid: uidRef.current,
        type: 'patient_joined',
        title: `Patient Waiting in Video Room`,
        body: `Patient Name: ${consultation.patientName} · Patient ID: ${consultation.patientCode} has joined consultation ${consultation.consultationCode}.`,
        patientName: String(consultation.patientName || '').slice(0, 120),
        patientCode: String(consultation.patientCode || '').slice(0, 20),
        consultationId: consultation.id,
        link: `/consultation/${consultation.id}`,
        read: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking notification failure
    }
  }, []);

  const attachFirestoreSignaling = useCallback(
    (pc: RTCPeerConnection, roomId: string) => {
      if (!firestoreDb || !uidRef.current) return;
      const myUid = uidRef.current;
      const myRole = roleRef.current;
      const roomRef = doc(firestoreDb, 'videoRooms', roomId);

      // Update our presence flag & clear stale offer/answer when joining as offerer
      const presenceKey = getPresenceField(myRole);
      const joinPatch: Record<string, any> = {
        [presenceKey]: true,
        status: 'active',
        updatedAt: serverTimestamp(),
      };
      updateDoc(roomRef, joinPatch).catch(() => {});

      // Listen to room document for presence + SDP offer/answer
      const unsubRoom = onSnapshot(
        roomRef,
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          const otherOnline =
            myRole === 'doctor'
              ? Boolean(data.patientOnline || data.workerOnline)
              : Boolean(data.doctorOnline);
          setPeerPresent(otherOnline);

          // Patient or ASHA worker acts as deterministic offerer to prevent glare
          if (myRole !== 'doctor' && otherOnline && !pc.localDescription && !lastSentOfferRef.current) {
            sendOfferSignal(pc, roomId, false);
          }

          // Doctor acts as answerer whenever a new offer arrives from the other participant
          if (
            myRole === 'doctor' &&
            data.offer?.sdp &&
            data.offerBy &&
            data.offerBy !== myUid &&
            data.offer.sdp !== lastRemoteOfferSdpRef.current
          ) {
            lastRemoteOfferSdpRef.current = data.offer.sdp;
            sendAnswerSignal(pc, roomId, data.offer);
          }

          // Offerer applies the answer once it arrives from the doctor
          if (
            myRole !== 'doctor' &&
            data.answer?.sdp &&
            data.answerBy &&
            data.answerBy !== myUid &&
            data.answer.sdp !== lastRemoteAnswerSdpRef.current &&
            pc.signalingState === 'have-local-offer'
          ) {
            lastRemoteAnswerSdpRef.current = data.answer.sdp;
            pc.setRemoteDescription(new RTCSessionDescription(data.answer))
              .then(() => flushPendingIce(pc))
              .catch(() => {});
          }
        },
        () => {
          setMediaError('Unable to connect to authenticated Firestore video room. Check permissions or rejoin.');
        }
      );

      // Listen to ICE candidates subcollection (bounded)
      const candidatesQuery = query(
        collection(firestoreDb, 'videoRooms', roomId, 'candidates'),
        orderBy('createdAt', 'asc'),
        limit(150)
      );
      const unsubCandidates = onSnapshot(
        candidatesQuery,
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const cid = change.doc.id;
            if (processedCandidateIdsRef.current.has(cid)) return;
            processedCandidateIdsRef.current.add(cid);
            const data = change.doc.data();
            if (data.senderUid === myUid) return;
            addRemoteIceCandidate(pc, {
              candidate: data.candidate,
              sdpMid: data.sdpMid ?? null,
              sdpMLineIndex: data.sdpMLineIndex ?? null,
            });
          });
        },
        () => {
          // ignore transient listener errors
        }
      );

      // Listen to live consent-based transcripts subcollection
      const transcriptsQuery = query(
        collection(firestoreDb, 'videoRooms', roomId, 'transcripts'),
        orderBy('createdAt', 'asc'),
        limit(100)
      );
      const unsubTranscripts = onSnapshot(
        transcriptsQuery,
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const entryId = change.doc.id;
            if (seenTranscriptIdsRef.current.has(entryId)) return;
            seenTranscriptIdsRef.current.add(entryId);
            const data = change.doc.data();
            if (data.senderUid === myUid) return;
            const line = `${data.speakerName}: ${data.text}`;
            setTranscript((prev) => `${prev ? prev + '\n' : ''}${line}`);
          });
        },
        () => {
          // ignore
        }
      );

      unsubsRef.current = [unsubRoom, unsubCandidates, unsubTranscripts];
    },
    [addRemoteIceCandidate, flushPendingIce, sendAnswerSignal, sendOfferSignal]
  );

  const joinVideoRoom = async (forceAudioOnly = false) => {
    const c = detail?.consultation;
    if (!c) return;
    if (c.status === 'pending' || c.status === 'rejected' || c.status === 'cancelled') {
      notify('Video room is created once the doctor accepts the consultation.', 'warning');
      return;
    }
    if (detail?.paymentLocked || needsConsultationPayment(c)) {
      const fee = normalizeConsultationFee(c.consultationFee ?? 0);
      notify(`Payment of ₹${fee} is required before joining this video consultation.`, 'warning');
      return;
    }

    let resolvedRoomId = detail?.room?.id || c.roomId;
    if (isFirebase) {
      if (!firestoreDb) {
        notify('Firestore is not initialized for secure video signaling.', 'error');
        return;
      }
      resolvedRoomId = await ensureFirestoreRoom(c);
    } else if (!resolvedRoomId) {
      notify('Video room is created once the doctor accepts the consultation.', 'warning');
      return;
    }

    roomIdRef.current = resolvedRoomId;
    setMediaError(null);
    setConnState('connecting');
    setAudioOnly(forceAudioOnly);
    setCamOn(!forceAudioOnly);
    setMicOn(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: forceAudioOnly ? false : { width: { ideal: 640 }, height: { ideal: 480 } },
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }

      const pc = new RTCPeerConnection({ iceServers: getIceServers() });
      pcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (evt) => {
        if (remoteVideoRef.current && evt.streams[0]) {
          remoteVideoRef.current.srcObject = evt.streams[0];
          iceRestartCountRef.current = 0;
          setConnState('connected');
        }
      };

      pc.onicecandidate = (evt) => {
        if (!evt.candidate || !roomIdRef.current) return;
        const activeRoom = roomIdRef.current;
        if (modeRef.current === 'firebase' && firestoreDb && uidRef.current) {
          const cid = makeClientId('ice');
          setDoc(doc(firestoreDb, 'videoRooms', activeRoom, 'candidates', cid), {
            id: cid,
            senderUid: uidRef.current,
            senderRole: roleRef.current,
            candidate: evt.candidate.candidate,
            sdpMid: evt.candidate.sdpMid ?? null,
            sdpMLineIndex: evt.candidate.sdpMLineIndex ?? null,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        } else {
          sendWsMessage({
            event: 'webrtc:ice',
            roomId: activeRoom,
            payload: evt.candidate.toJSON(),
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === 'connected' || state === 'completed') {
          iceRestartCountRef.current = 0;
          setConnState('connected');
        } else if (state === 'disconnected' || state === 'failed') {
          setConnState('reconnecting');
          if (iceRestartCountRef.current < 3 && roleRef.current !== 'doctor' && roomIdRef.current) {
            iceRestartCountRef.current += 1;
            const delay = iceRestartCountRef.current * 1500;
            if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
            reconnectTimerRef.current = window.setTimeout(() => {
              if (pcRef.current && roomIdRef.current) {
                sendOfferSignal(pcRef.current, roomIdRef.current, true);
              }
            }, delay);
          } else if (state === 'failed') {
            setMediaError(
              'Connection dropped. Please retry the call or switch to Audio-Only mode.'
            );
          }
        }
      };

      joinedRef.current = true;
      if (modeRef.current === 'firebase') {
        attachFirestoreSignaling(pc, resolvedRoomId);
        if (roleRef.current !== 'doctor') {
          sendPatientJoinedNotification(c);
        }
      } else {
        sendWsMessage({ event: 'room:join', roomId: resolvedRoomId });
      }
      setConnState('waiting');
    } catch (err: any) {
      setMediaError(
        err?.name === 'NotAllowedError'
          ? 'Camera or microphone permission was denied. Grant browser permission or try Audio-Only.'
          : 'No camera or microphone detected on this device. You can continue with consultation notes and AI summary.'
      );
      setConnState('idle');
    }
  };

  // Handle Express WebSocket signaling events (OTP mode)
  useEffect(() => {
    if (isFirebase || !lastWsEvent || !roomIdRef.current) return;
    const pc = pcRef.current;
    const activeRoom = roomIdRef.current;
    const { event, data } = lastWsEvent;

    if (event === 'room:error') {
      setMediaError(data?.error || 'Could not join video room.');
      notify(data?.error || 'Could not join video room.', 'error');
      if (data?.code === 'PAYMENT_REQUIRED') {
        cleanupMedia();
        loadDetail();
      }
      return;
    }
    if (event === 'room:peer_joined') {
      setPeerPresent(true);
      if (pc && roleRef.current !== 'doctor') {
        sendOfferSignal(pc, activeRoom, false);
      }
    } else if (event === 'room:peer_left') {
      setPeerPresent(false);
      if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
      setConnState((prev) => (prev === 'idle' ? 'idle' : 'waiting'));
    } else if (event === 'webrtc:offer' && pc && data?.payload) {
      sendAnswerSignal(pc, activeRoom, data.payload);
    } else if (event === 'webrtc:answer' && pc && data?.payload) {
      pc.setRemoteDescription(new RTCSessionDescription(data.payload))
        .then(() => flushPendingIce(pc))
        .catch(() => {});
    } else if (event === 'webrtc:ice' && pc && data?.payload) {
      addRemoteIceCandidate(pc, data.payload);
    } else if (event === 'room:transcript' && data?.payload?.text) {
      setTranscript((prev) => `${prev ? prev + '\n' : ''}${data.payload.text}`);
    }
  }, [lastWsEvent?.ts, isFirebase, addRemoteIceCandidate, flushPendingIce, sendAnswerSignal, sendOfferSignal, notify]);

  const toggleMic = () => {
    const stream = localStreamRef.current;
    const next = !micOn;
    if (stream) {
      stream.getAudioTracks().forEach((t) => (t.enabled = next));
    }
    setMicOn(next);
  };

  const toggleCam = () => {
    if (audioOnly) return;
    const stream = localStreamRef.current;
    const next = !camOn;
    if (stream) {
      stream.getVideoTracks().forEach((t) => (t.enabled = next));
    }
    setCamOn(next);
  };

  const switchToAudioOnly = () => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getVideoTracks().forEach((t) => {
        t.enabled = false;
        t.stop();
      });
    }
    setAudioOnly(true);
    setCamOn(false);
    notify('Switched to audio-only low-bandwidth mode.', 'info');
  };

  const shareTranscriptEntry = useCallback(
    (speakerName: string, text: string) => {
      const activeRoom = roomIdRef.current;
      if (!activeRoom || !text.trim()) return;
      if (modeRef.current === 'firebase' && firestoreDb && uidRef.current) {
        const entryId = makeClientId('trn');
        seenTranscriptIdsRef.current.add(entryId);
        setDoc(doc(firestoreDb, 'videoRooms', activeRoom, 'transcripts', entryId), {
          id: entryId,
          senderUid: uidRef.current,
          speakerName: String(speakerName || 'Participant').slice(0, 120),
          text: text.trim().slice(0, 2000),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      } else {
        sendWsMessage({
          event: 'room:transcript',
          roomId: activeRoom,
          payload: { text: `${speakerName}: ${text.trim()}` },
        });
      }
    },
    [sendWsMessage]
  );

  const handleConsentDecision = async (granted: boolean) => {
    setConsentPromptOpen(false);
    if (!detail?.consultation?.id) return;
    try {
      await apiFetch(`/api/consultations/${detail.consultation.id}/consent`, {
        method: 'POST',
        body: JSON.stringify({ granted }),
      });
    } catch {
      notify('Could not record transcription consent.', 'error');
      return;
    }

    if (!granted) {
      setConsentGranted(false);
      notify('Transcription declined. No conversation text will be captured.', 'info');
      return;
    }
    setConsentGranted(true);

    const SpeechCtor =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechCtor) {
      notify('Browser live speech capture unavailable — you can type/paste consultation notes manually below.', 'warning');
      setTranscribing(true);
      return;
    }
    try {
      const rec = new SpeechCtor();
      rec.lang = transSpeechLang;
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event: any) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            const spoken = event.results[i][0].transcript.trim();
            if (!spoken) continue;
            const speaker = auth.user?.fullName || 'Participant';
            const chunk = `${speaker}: ${spoken}`;
            setTranscript((prev) => `${prev ? prev + '\n' : ''}${chunk}`);
            shareTranscriptEntry(speaker, spoken);
          }
        }
      };
      rec.onend = () => setTranscribing(false);
      recRef.current = rec;
      rec.start();
      setTranscribing(true);
    } catch {
      notify('Could not start transcription mic. You can enter notes manually.', 'warning');
    }
  };

  const handleGenerateSummary = async () => {
    if (!detail?.consultation?.id || !transcript.trim()) {
      notify('Enter or capture consultation conversation notes first.', 'error');
      return;
    }
    setGeneratingSummary(true);
    try {
      const res = await apiFetch('/api/ai/consultation-summary', {
        method: 'POST',
        body: JSON.stringify({
          consultationId: detail.consultation.id,
          transcript,
          patientName: detail.consultation.patientName,
          patientCode: detail.consultation.patientCode,
          doctorName: detail.consultation.doctorName,
          initialSymptoms: detail.consultation.symptoms,
        }),
      });
      setSummaryDraft(res.summary);
      notify('AI draft summary ready for doctor review.', 'success');
    } catch (err: any) {
      notify(err?.message || 'AI summary generation failed.', 'error');
    } finally {
      setGeneratingSummary(false);
    }
  };

  const handleApproveSummary = async () => {
    if (!detail?.consultation?.id || !summaryDraft) return;
    try {
      await apiFetch(`/api/consultations/${detail.consultation.id}/summary/approve`, {
        method: 'POST',
        body: JSON.stringify({ ...summaryDraft, transcript }),
      });
      notify('Summary approved and consultation marked Completed.', 'success');
      navigate(backPath);
    } catch (err: any) {
      notify(err?.message || 'Could not approve summary.', 'error');
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-[#727780]">Loading consultation room...</div>;
  }
  if (error || !detail) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6">
        <p className="text-[15px] text-[#DC2626]">{error || 'Consultation not found.'}</p>
        <button onClick={() => navigate(backPath)} className="rounded-full bg-[#101114] text-white px-5 py-2.5 text-[14px]">
          Go Back
        </button>
      </div>
    );
  }

  const c = detail.consultation;
  const fee = normalizeConsultationFee(c.consultationFee ?? 0);
  const paymentLocked = Boolean(detail.paymentLocked) || needsConsultationPayment(c);

  if (paymentLocked) {
    return (
      <div className="min-h-screen bg-[#FAFAFB] text-[#101114]">
        <header className="bg-white border-b border-[#E5E7EB] px-4 md:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate(backPath)}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#727780] hover:text-[#101114] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Back to Dashboard
            </button>
            <span aria-hidden="true" className="text-[#E5E7EB]">|</span>
            <span className="text-[13px] font-mono text-[#2457D6] font-semibold">{c.consultationCode}</span>
          </div>
          <div className="flex items-center gap-3 text-[13px]">
            <StatusText status={c.status} />
            <PaymentStatusText status={c.paymentStatus} fee={fee} isSimulated={c.isSimulatedPayment} />
          </div>
        </header>

        <main className="max-w-xl mx-auto p-6 md:py-16">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-8 space-y-6 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#FEF3C7] text-[#92400E] mx-auto flex items-center justify-center">
              <Lock className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h1 className="text-[22px] font-bold text-[#101114]">Video Consultation Locked</h1>
              <p className="text-[14px] text-[#727780]">
                {isDoctor
                  ? `Waiting for patient payment of ${formatInrFee(fee)} before the video room unlocks.`
                  : `Complete the consultation fee payment of ${formatInrFee(fee)} to unlock your video call with ${c.doctorName}.`}
              </p>
            </div>

            <div className="bg-[#F6F7F9] rounded-xl p-4 text-left text-[13px] space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-[#727780]">Patient</span>
                <span className="font-semibold text-[#101114]">{c.patientName} ({c.patientCode})</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#727780]">Doctor</span>
                <span className="font-semibold text-[#101114]">{c.doctorName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#727780]">Appointment</span>
                <span className="font-mono text-[#101114] tabular-nums">{c.slotDate} at {formatSlotTime12h(c.slotTime)}</span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-[#E5E7EB]">
                <span className="font-semibold text-[#101114]">Consultation Fee (OP Fee)</span>
                <span className="font-bold font-mono text-[15px] text-[#101114]">{formatInrFee(fee)}</span>
              </div>
            </div>

            {!isDoctor ? (
              <div className="space-y-3">
                <button
                  onClick={() => setPayModalOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#2457D6] text-white py-3.5 px-6 text-[14px] font-semibold hover:bg-[#1E47B0] cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" /> Pay ₹{fee} to Join Consultation
                </button>
                <p className="text-[12px] text-[#727780]">
                  Development Mode — Simulated Payment (no real money charged).
                </p>
              </div>
            ) : (
              <button
                onClick={() => loadDetail()}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-[#D1D5DB] px-5 py-2.5 text-[13px] font-medium hover:bg-[#F6F7F9] cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" /> Check Payment Status
              </button>
            )}
          </div>
        </main>

        {payModalOpen && (
          <SimulatedPaymentModal
            consultation={c}
            onClose={() => setPayModalOpen(false)}
            onComplete={(result) => {
              setPayModalOpen(false);
              if (result.outcome === 'success') {
                notify('Simulated payment succeeded! Video consultation room unlocked.', 'success');
                loadDetail();
              } else {
                notify('Simulated payment failed. Video room remains locked.', 'warning');
                loadDetail();
              }
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-[#101114]">
      <header className="bg-white border-b border-[#E5E7EB] px-4 md:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              cleanupMedia();
              navigate(backPath);
            }}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#727780] hover:text-[#101114] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" /> Exit Room
          </button>
          <span aria-hidden="true" className="text-[#E5E7EB]">|</span>
          <span className="text-[13px] font-mono text-[#2457D6] font-semibold">{c.consultationCode}</span>
        </div>
        <div className="flex items-center gap-3 text-[13px]">
          <StatusText status={c.status} />
          <PaymentStatusText status={c.paymentStatus} fee={fee} isSimulated={c.isSimulatedPayment} />
          <PriorityText priority={c.priority} />
          {connState !== 'idle' && (
            <span className="font-mono tabular-nums text-[#727780]">{formatTimer(elapsedSec)}</span>
          )}
        </div>
      </header>

      <main className="max-w-[1200px] mx-auto p-4 md:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Video / Audio Call Panel */}
        <section className="lg:col-span-7 space-y-4">
          <div className="bg-[#101114] rounded-2xl overflow-hidden aspect-video relative flex items-center justify-center">
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
            {connState !== 'connected' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-6 text-white/90 space-y-2">
                {connState === 'reconnecting' ? (
                  <RefreshCw className="w-7 h-7 text-amber-400 animate-spin" />
                ) : (
                  <Wifi className="w-7 h-7 text-[#60A5FA]" />
                )}
                <p className="text-[16px] font-semibold">
                  {connState === 'idle'
                    ? 'Ready to join secure WebRTC room'
                    : connState === 'connecting'
                    ? 'Requesting camera & microphone...'
                    : connState === 'reconnecting'
                    ? 'Reconnecting media stream...'
                    : peerPresent
                    ? 'Participant joined — establishing video/audio...'
                    : 'Waiting for other participant to join...'}
                </p>
                <p className="text-[12px] text-white/60">
                  {audioOnly ? 'Audio-only low-bandwidth mode · ' : ''}
                  {isFirebase ? 'Authenticated Firestore signaling' : 'Authenticated WebSocket signaling'} ·{' '}
                  {hasTurnConfigured ? 'STUN + TURN relay' : 'Google STUN (direct connection)'}
                </p>
              </div>
            )}
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`absolute bottom-3 right-3 w-36 aspect-video rounded-xl border border-white/20 object-cover bg-black ${
                audioOnly || connState === 'idle' ? 'hidden' : ''
              }`}
            />
          </div>

          {mediaError && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-[13px] text-amber-900">
              {mediaError}
            </div>
          )}

          <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            {connState === 'idle' ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={() => joinVideoRoom(false)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#2457D6] text-white px-5 py-2.5 text-[13px] font-medium hover:bg-[#1E47B0] cursor-pointer"
                >
                  <Video className="w-4 h-4" /> Join Video Call
                </button>
                <button
                  onClick={() => joinVideoRoom(true)}
                  className="inline-flex items-center gap-2 rounded-full border border-[#D1D5DB] px-5 py-2.5 text-[13px] font-medium hover:bg-[#F6F7F9] cursor-pointer"
                >
                  <Mic className="w-4 h-4" /> Audio-Only (Low Bandwidth)
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={toggleMic}
                  className={`p-2.5 rounded-full border cursor-pointer ${
                    micOn ? 'border-[#E5E7EB] text-[#101114]' : 'bg-[#DC2626] border-[#DC2626] text-white'
                  }`}
                  aria-label="Toggle microphone"
                >
                  {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                </button>
                {!audioOnly && (
                  <button
                    onClick={toggleCam}
                    className={`p-2.5 rounded-full border cursor-pointer ${
                      camOn ? 'border-[#E5E7EB] text-[#101114]' : 'bg-[#DC2626] border-[#DC2626] text-white'
                    }`}
                    aria-label="Toggle camera"
                  >
                    {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  </button>
                )}
                {!audioOnly && (
                  <button
                    onClick={switchToAudioOnly}
                    className="rounded-full border border-[#D1D5DB] px-3.5 py-2 text-[12px] font-medium text-[#101114] hover:bg-[#F6F7F9] cursor-pointer"
                  >
                    Audio-Only
                  </button>
                )}
                <button
                  onClick={cleanupMedia}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#DC2626] text-white px-4 py-2 text-[13px] font-medium cursor-pointer"
                >
                  <PhoneOff className="w-4 h-4" /> End Call
                </button>
              </div>
            )}

            <button
              onClick={() => {
                if (transcribing) {
                  try {
                    recRef.current?.stop();
                  } catch {
                    // ignore
                  }
                  setTranscribing(false);
                } else {
                  setConsentPromptOpen(true);
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12px] font-medium border cursor-pointer ${
                transcribing
                  ? 'bg-red-50 border-red-200 text-[#DC2626]'
                  : 'border-[#E5E7EB] text-[#101114] hover:bg-[#F6F7F9]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {transcribing ? 'Stop Transcription' : 'Consent Transcription'}
            </button>
          </div>

          {consentPromptOpen && (
            <div className="bg-[#EAF1FF] border border-[#BFDBFE] rounded-xl p-5 space-y-3">
              <p className="text-[14px] font-bold text-[#101114]">Explicit Consent for Transcription</p>
              <p className="text-[13px] text-[#374151]">
                With participant permission, spoken Telugu or English words are converted to draft text so the doctor can review clinical notes faster. Raw audio is never stored.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={transSpeechLang}
                  onChange={(e) => setTransSpeechLang(e.target.value as 'te-IN' | 'en-IN')}
                  className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[13px]"
                >
                  <option value="te-IN">Telugu (te-IN)</option>
                  <option value="en-IN">English (en-IN)</option>
                </select>
                <button
                  onClick={() => handleConsentDecision(true)}
                  className="rounded-full bg-[#2457D6] text-white px-4 py-1.5 text-[13px] font-medium cursor-pointer"
                >
                  I Consent — Start
                </button>
                <button
                  onClick={() => handleConsentDecision(false)}
                  className="rounded-full bg-white border border-[#D1D5DB] px-4 py-1.5 text-[13px] font-medium cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Details, Notes & Doctor AI Summary Panel */}
        <section className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 space-y-2 text-[14px]">
            <h2 className="font-bold text-[16px] text-[#101114]">Consultation Details</h2>
            <p><span className="text-[#727780]">Patient:</span> <strong>{c.patientName}</strong> ({c.patientCode})</p>
            <p><span className="text-[#727780]">Doctor:</span> <strong>{c.doctorName}</strong></p>
            <p><span className="text-[#727780]">Symptoms:</span> {c.symptoms}</p>
            {c.symptomSummary && <p className="text-[13px] text-[#2457D6]">{c.symptomSummary}</p>}
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[#101114]">Consultation Notes / Transcript</h3>
              {consentGranted && <span className="text-[11px] font-semibold text-[#15803D]">Consent recorded</span>}
            </div>
            <textarea
              rows={5}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Live consent-based transcript appears here, or enter Telugu/English discussion notes..."
              className="w-full rounded-xl border border-[#D1D5DB] p-3 text-[13px] leading-[1.5]"
            />
            {isDoctor && (
              <button
                disabled={generatingSummary}
                onClick={handleGenerateSummary}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#101114] text-white py-2.5 px-4 text-[13px] font-medium hover:bg-[#2457D6] disabled:opacity-60 cursor-pointer"
              >
                {generatingSummary ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                Generate AI Consultation Draft
              </button>
            )}
          </div>

          {summaryDraft && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 space-y-3 text-[13px]">
              <h3 className="text-[15px] font-bold text-[#101114]">
                {summaryDraft.approved ? 'Doctor-Approved Summary' : 'Editable Draft Summary (Requires Confirmation)'}
              </h3>
              <div>
                <label className="text-[11px] font-semibold text-[#727780]">Discussion Summary</label>
                <textarea
                  rows={2}
                  disabled={!isDoctor || summaryDraft.approved}
                  value={summaryDraft.discussionSummary || ''}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, discussionSummary: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] p-2 mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#727780]">Medical Suggestions</label>
                <textarea
                  rows={2}
                  disabled={!isDoctor || summaryDraft.approved}
                  value={summaryDraft.medicalSuggestions || ''}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, medicalSuggestions: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] p-2 mt-1"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[#727780]">Medication Instructions</label>
                <textarea
                  rows={2}
                  disabled={!isDoctor || summaryDraft.approved}
                  value={summaryDraft.medicationInstructions || ''}
                  onChange={(e) => setSummaryDraft({ ...summaryDraft, medicationInstructions: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] p-2 mt-1"
                />
              </div>
              {isDoctor && !summaryDraft.approved && (
                <button
                  onClick={handleApproveSummary}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#15803D] text-white py-2.5 px-4 text-[13px] font-medium cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> Confirm, Share & Complete
                </button>
              )}
            </div>
          )}
          {isFirebase && (
            <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 space-y-3">
              <h3 className="text-[15px] font-bold text-[#101114]">Consultation Messages</h3>
              <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                {messages.length === 0 ? (
                  <p className="text-[12px] text-[#727780]">No messages yet. Send a quick note to the other participant.</p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl px-3 py-2 text-[13px] ${
                        m.senderUid === auth.user?.id
                          ? 'bg-[#EAF1FF] text-[#101114] ml-6'
                          : 'bg-[#F6F7F9] text-[#101114] mr-6'
                      }`}
                    >
                      <p className="text-[11px] font-semibold text-[#4B5563]">{m.senderName}</p>
                      <p className="mt-0.5 whitespace-pre-wrap">{m.text}</p>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  maxLength={2000}
                  placeholder="Type a message..."
                  className="flex-1 rounded-full border border-[#D1D5DB] px-3.5 py-2 text-[13px] focus:border-[#2457D6] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sendingMessage || !messageText.trim()}
                  className="inline-flex items-center justify-center rounded-full bg-[#2457D6] text-white p-2.5 disabled:opacity-50 cursor-pointer"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
