"use client";

import { useTranslations } from "next-intl";

import { WizardStepper } from "../_shared/wizard-stepper";

import type { WizardStep } from "./wizard-state";

export interface StepperProps {
    current: WizardStep;
    farthest: WizardStep;
    onStepClick?: (step: WizardStep) => void;
}

const ORDER: WizardStep[] = ["upload", "mapping", "review", "importing", "done"];

/** The import wizard's step indicator: the shared {@link WizardStepper} over the five import steps. */
export function Stepper({ current, farthest, onStepClick }: StepperProps): React.JSX.Element {
    const t = useTranslations("ProductsImport.steps");
    return (
        <WizardStepper
            aria-label={t("aria")}
            steps={ORDER.map((step) => ({ key: step, label: t(step) }))}
            current={current}
            farthest={farthest}
            onStepClick={onStepClick}
        />
    );
}
