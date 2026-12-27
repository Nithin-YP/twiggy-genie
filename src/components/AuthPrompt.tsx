'use client';

import { useEffect } from "react";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { LogoMark } from "@/components/Logo";

interface AuthPromptProps {
  open: boolean;
  onClose: () => void;
  next: string;
  message?: string;
}

export default function AuthPrompt({ open, onClose, next, message }: AuthPromptProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  const nextParam = encodeURIComponent(next);
  const signupHref = "/login?mode=signup&next=" + nextParam;
  const loginHref = "/login?next=" + nextParam;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="auth-prompt-title">
        <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
        <div className="modal-mark">
          <LogoMark size={40} />
        </div>
        <span className="eyebrow">One quick step</span>
        <h2 id="auth-prompt-title">Create an account to order</h2>
        <p className="modal-lead">
          {message ||
            "Add dishes, talk to Genie and check out with your diet, allergens and budget applied automatically."}
        </p>
        <ul className="modal-points">
          <li>
            <Icon name="shield" size={16} /> Diet and allergen rules checked before anything is added
          </li>
          <li>
            <Icon name="bag" size={16} /> Your cart and order history stay with your account
          </li>
          <li>
            <Icon name="spark" size={16} /> Order by chatting with Genie or browsing the menu
          </li>
        </ul>
        <div className="modal-actions">
          <Link href={signupHref} className="btn btn-primary btn-block">
            Create account
          </Link>
          <Link href={loginHref} className="btn btn-ghost btn-block">
            I already have an account
          </Link>
        </div>
        <p className="modal-foot">Free to join. Takes under a minute.</p>
      </div>
    </div>
  );
}
