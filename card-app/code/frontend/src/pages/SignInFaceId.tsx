import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { StatusBar } from "@/components/ui/StatusBar";
import { FaceID } from "@/components/FaceID";
import Wordmark from "@/components/Wordmark";

// Sample-mode sign-in: the Face ID animation filmed for the investor demo,
// restored from the app's pure-mock version. Tapping it goes straight in.

// Auth-success animation timeline (ms after Face ID tap):
//   t=0      phase → 1    corners fade, ring strokes in clockwise from 12
//   t=350    phase → 2    inner face (eyes / nose / mouth) fades out
//   t=600    phase → 3    checkmark draws ('\' leg first, '/' leg after)
//   t=1100   phase → 4    sign-in page fades out
//   t=1500                navigate to /dashboard
const T_FACE_FADE = 350;
const T_CHECK_DRAW = 600;
const T_PAGE_FADE = 1100;
const T_NAVIGATE = 1500;

export default function SignInFaceId() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<0 | 1 | 2 | 3 | 4>(0);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Clear any pending phase advances on unmount so a route change mid-flight
  // doesn't fire setState on an unmounted component.
  useEffect(() => {
    return () => {
      for (const t of timersRef.current) clearTimeout(t);
      timersRef.current = [];
    };
  }, []);

  const handleBiometric = () => {
    if (phase !== 0) return;
    setPhase(1);
    timersRef.current.push(setTimeout(() => setPhase(2), T_FACE_FADE));
    timersRef.current.push(setTimeout(() => setPhase(3), T_CHECK_DRAW));
    timersRef.current.push(setTimeout(() => setPhase(4), T_PAGE_FADE));
    timersRef.current.push(
      setTimeout(() => navigate("/dashboard"), T_NAVIGATE),
    );
  };

  const inSuccess = phase > 0;

  return (
    <motion.div
      className="h-svh bg-background flex flex-col overflow-hidden"
      initial={false}
      animate={{ opacity: phase >= 4 ? 0 : 1 }}
      transition={{ duration: 0.4, ease: "easeOut" }}
    >
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain flex flex-col items-center justify-center px-8">
        {/* Logo / Brand */}
        <motion.div
          initial={{
            opacity: 0,
            y: 20,
          }}
          animate={{
            opacity: 1,
            y: 0,
          }}
          transition={{
            duration: 0.6,
            ease: "easeOut",
          }}
          className="text-center mb-16"
        >
          <Wordmark height={28} className="text-foreground mb-2" />
          {/* <p className="text-sm text-stone tracking-wide">
            The New Standard of Credit.
          </p> */}
        </motion.div>

        {/* Biometric Prompt — fade in only (no scale grow). Mount fade
            completes at t=1.0s (delay 0.5s + duration 0.5s); the ambient
            pulse below is delayed to start at that boundary so it doesn't
            run while the button is still appearing. */}
        <motion.button
          initial={{
            opacity: 0,
          }}
          animate={{
            opacity: 1,
          }}
          transition={{
            duration: 0.5,
            delay: 0.5,
          }}
          onClick={handleBiometric}
          disabled={inSuccess}
          className="flex flex-col items-center gap-4 p-8"
        >
          <div className="relative">
            <motion.div
              animate={
                inSuccess
                  ? { boxShadow: "0 0 0 0 hsl(var(--silver) / 0)" }
                  : {
                      boxShadow: [
                        "0 0 0 0 hsl(var(--silver) / 0.25)",
                        "0 0 0 16px hsl(var(--silver) / 0)",
                      ],
                    }
              }
              transition={
                inSuccess
                  ? { duration: 0.2, ease: "easeOut" }
                  : {
                      duration: 2,
                      repeat: Infinity,
                      ease: "easeOut",
                      delay: 1.0,
                    }
              }
              className="w-20 h-20 rounded-full bg-charcoal border border-ash flex items-center justify-center"
            >
              <FaceID
                size={36}
                className="text-silver"
                phase={phase >= 3 ? 3 : (phase as 0 | 1 | 2)}
              />
            </motion.div>
          </div>
          {/* Caption — fades out as soon as the success animation kicks off
              so it doesn't read as a competing instruction during the morph. */}
          <motion.div
            className="text-center"
            initial={false}
            animate={{ opacity: inSuccess ? 0 : 1 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <p className="text-sm text-foreground mb-1">Face ID</p>
            <p className="text-xs text-stone">Tap to Authenticate</p>
          </motion.div>
        </motion.button>

        {/* Alternative Sign In */}
        <motion.div
          initial={{
            opacity: 0,
          }}
          animate={{
            opacity: 1,
          }}
          transition={{
            duration: 0.5,
            delay: 0.6,
          }}
          className="mt-12"
        >
          {/* <button className="font-ui text-sm text-stone hover:text-foreground transition-colors tracking-[0.12em] uppercase">
            Use passcode instead
          </button> */}
        </motion.div>
      </main>

      {/* Footer */}
      <motion.div
        initial={{
          opacity: 0,
        }}
        animate={{
          opacity: 1,
        }}
        transition={{
          duration: 0.5,
          delay: 0.8,
        }}
        className="pb-12 text-center"
      >
        <p className="standard-label-sm">
          © 2026 23 STREET Sample Co. All rights reserved.
        </p>
      </motion.div>
    </motion.div>
  );
}
