"use client";

import { useTranslations } from "next-intl";

import { WizardStepper } from "../_shared/wizard-stepper";

import type { WizardStep } from "./wizard-state";

export interface StepperProps {
    current: WizardStep;
    farthest: WizardStep;
    onStepClick?: (step: WizardStep) => void;
}

const ORDER: WizardStep[] = ["filter", "review", "exporting", "done"];

/** The export wizard's step indicator: the shared {@link WizardStepper} over the four export steps. */
export function Stepper({ current, farthest, onStepClick }: StepperProps): React.JSX.Element {
    const t = useTranslations("ProductsExport.steps");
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
