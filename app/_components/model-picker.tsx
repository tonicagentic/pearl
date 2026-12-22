"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckIcon, ChevronDownIcon } from "@/components/ui/icons";

import { cn } from "@/lib/utils";
import {
  COMPOSER_MODELS,
  COMPOSER_MODEL_SECTIONS,
  getImageModelSelection,
  getModelSelection,
  getVectorModelSelection,
  IMAGE_MODEL_SECTION,
  IMAGE_MODELS,
  setImageModelSelection,
  setModelSelection,
  setVectorModelSelection,
  subscribeImageModelSelection,
  subscribeModelSelection,
  subscribeVectorModelSelection,
  VECTOR_MODEL_SECTION,
  VECTOR_MODELS,
  type ComposerModel,
  type ComposerModelSection } from "@/app/_components/model-selection";

const FREE_MODEL_SECTIONS: readonly ComposerModelSection[] = [
  {
    id: "free-auto",
    title: "Free models",
    description:
      "Pearl chooses from the included Token Pass models. Upgrade for the full catalog.",
    models: [
      { key: "auto", label: "Free", company: "Pearl" },
    ],
  },
];

// Composer model picker, following assistant-ui's composer-model-picker
// anatomy (assistant-ui.com/elements/composer-model-picker): a small pill in
// the composer's action row names the active model and opens a short list to
// switch it. The trigger and menu are fully controlled — neither closes
// itself, so outside pointer-downs and Escape are handled here.
//
// Chat, image, and vector models are separate radio groups so picking an
// image or vector model never replaces the model that writes replies.
export function ComposerModelPicker({ disabled = false }: { disabled?: boolean }) {
  const selectedKey = useSyncExternalStore(
    subscribeModelSelection,
    getModelSelection,
    // The module state is identical on server and client (default until a
    // picker interaction), so the same getter serves as getServerSnapshot.
    getModelSelection,
  );
  const selectedImageKey = useSyncExternalStore(
    subscribeImageModelSelection,
    getImageModelSelection,
    getImageModelSelection,
  );
  const selectedVectorKey = useSyncExternalStore(
    subscribeVectorModelSelection,
    getVectorModelSelection,
    getVectorModelSelection,
  );
  const [open, setOpen] = useState(false);
  const [modelAccess, setModelAccess] = useState<"token-pass" | "full" | null>(
    null,
  );
  const rootRef = useRef<HTMLDivElement>(null);
  const freeTier = modelAccess === "token-pass";

  useEffect(() => {
    let active = true;
    void fetch("/api/billing/status")
      .then(async (response) => {
        if (!response.ok) return;
        const status = (await response.json()) as {
          modelAccess?: "token-pass" | "full";
        };
        if (active) setModelAccess(status.modelAccess ?? "full");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (freeTier && selectedKey !== "auto") setModelSelection("auto");
  }, [freeTier, selectedKey]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const selected = freeTier
    ? FREE_MODEL_SECTIONS[0].models[0]
    : COMPOSER_MODELS.find((model) => model.key === selectedKey) ??
      COMPOSER_MODELS[0];
  const selectedImage =
    IMAGE_MODELS.find((model) => model.key === selectedImageKey) ??
    IMAGE_MODELS[0];
  const selectedVector =
    VECTOR_MODELS.find((model) => model.key === selectedVectorKey) ??
    VECTOR_MODELS[0];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Model: ${selected.label}; Image: ${selectedImage.label}; Vector: ${selectedVector.label}`}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        className="text-muted-foreground hover:text-foreground flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-50"
      >
        {selected.label}
        <ChevronDownIcon
          className={cn("size-3 transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div
          role={freeTier ? "dialog" : "listbox"}
          aria-label={freeTier ? "Upgrade plan" : "Models"}
          className="bg-popover border-border/60 absolute bottom-full left-0 z-50 mb-2 max-h-[min(28rem,70vh)] w-72 overflow-y-auto rounded-xl border p-1 shadow-lg"
        >
          {freeTier ? (
            <FreePlanUpgrade onClose={() => setOpen(false)} />
          ) : (
            <>
              {COMPOSER_MODEL_SECTIONS.map((section, sectionIndex) => (
                <ModelSection
                  key={section.id}
                  section={section}
                  selectedKey={selected.key}
                  sectionIndex={sectionIndex}
                  onSelect={(key) => {
                    setModelSelection(key);
                    setOpen(false);
                  }}
                />
              ))}
              <ModelSection
                section={IMAGE_MODEL_SECTION}
                selectedKey={selectedImage.key}
                sectionIndex={COMPOSER_MODEL_SECTIONS.length}
                onSelect={(key) => {
                  setImageModelSelection(key);
                }}
              />
              <ModelSection
                section={VECTOR_MODEL_SECTION}
                selectedKey={selectedVector.key}
                sectionIndex={COMPOSER_MODEL_SECTIONS.length + 1}
                onSelect={(key) => {
                  setVectorModelSelection(key);
                }}
              />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

function FreePlanUpgrade({ onClose }: { readonly onClose: () => void }) {
  const benefits = [
    "Every available model",
    "Thinking levels and specialized work modes",
    "Cloud Coding and higher usage limits",
  ] as const;

  return (
    <div className="p-3">
      <div className="mb-4 text-center">
        <span className="bg-primary/10 text-primary inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold tracking-wide">
          PEARL MONTHLY
        </span>
        <div className="text-foreground mt-2 text-base font-semibold">
          Unlock the full Pearl experience
        </div>
        <div className="text-muted-foreground mt-1 text-xs leading-relaxed">
          Free keeps things simple. Upgrade when you want more control and room
          to work.
        </div>
      </div>
      <div className="bg-muted/50 mb-3 space-y-2.5 rounded-xl p-3">
        {benefits.map((benefit) => (
          <div key={benefit} className="text-foreground flex items-center gap-2 text-xs">
            <span className="bg-primary text-primary-foreground flex size-4 shrink-0 items-center justify-center rounded-full text-[10px]">
              ✓
            </span>
            {benefit}
          </div>
        ))}
      </div>
      <a
        href="/billing"
        onClick={onClose}
        className="bg-primary text-primary-foreground flex min-h-10 items-center justify-center rounded-full px-4 text-sm font-semibold transition-opacity hover:opacity-90"
      >
        Upgrade to Pearl Monthly
      </a>
      <button
        type="button"
        onClick={onClose}
        className="text-muted-foreground hover:text-foreground mt-1 flex min-h-9 w-full items-center justify-center text-xs font-medium transition-colors"
      >
        Keep using Free
      </button>
    </div>
  );
}

function ModelSection({
  section,
  selectedKey,
  sectionIndex,
  onSelect }: {
  readonly section: ComposerModelSection;
  readonly selectedKey: string;
  readonly sectionIndex: number;
  readonly onSelect: (key: string) => void;
}) {
  return (
    <div
      className={cn(sectionIndex > 0 && "mt-1 border-t border-border/60 pt-1")}
      role="group"
      aria-label={section.title}
    >
      <div className="px-2.5 pb-1 pt-1.5">
        <div className="text-muted-foreground text-[11px] font-medium tracking-wide">
          {section.title}
        </div>
        {section.description ? (
          <div className="text-muted-foreground mt-0.5 text-[11px] leading-snug">
            {section.description}
          </div>
        ) : null}
      </div>
      {section.models.map((model: ComposerModel) => {
        const isSelected = model.key === selectedKey;
        return (
          <button
            key={model.key}
            type="button"
            role="option"
            aria-selected={isSelected}
            onClick={() => onSelect(model.key)}
            className={cn(
              "hover:bg-accent flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
              isSelected && "bg-accent/60",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="text-foreground block font-medium">
                {model.label}
              </span>
              <span className="text-muted-foreground block text-[11px]">
                {`by ${model.company}`}
              </span>
              {model.openWeight ? (
                <span className="bg-muted text-muted-foreground mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium">
                  Open Weight
                </span>
              ) : null}
            </span>
            {isSelected ? (
              <CheckIcon className="text-foreground size-3.5 shrink-0" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
