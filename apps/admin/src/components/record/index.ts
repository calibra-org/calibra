/**
 * The record-page kit (`apps/admin/docs/detail-pages.md` §5.1): every `[id]` and `/new` page, and the
 * sheets and dialogs that stand in for one, are built from these. Admin-only; panel-kit is untouched.
 */
export {
    ActivityComposer,
    type ActivityComposerProps,
    ActivityFeed,
    type ActivityFeedProps,
    type ActivityFilter,
    type ActivitySegment,
} from "./activity-feed";
export type { ActivityActor, ActivityItem } from "#/lib/activity/activity";
export { ChipsCombobox, type ChipsComboboxProps } from "./chips-combobox";
export { ConflictDialog, type ConflictDialogProps } from "./conflict-dialog";
export { CopyButton, CopyField, type CopyFieldProps } from "./copy-field";
export { Disclosure, type DisclosureProps } from "./disclosure";
export { Field, FieldGrid, type FieldProps, fieldDescribedBy } from "./field";
export { KeyValue, KeyValueList, type KeyValueProps } from "./key-value-list";
export {
    ConfirmLeaveDialog,
    LeaveGuard,
    LeaveGuardBoundary,
    type LeaveGuardApi,
    type LeaveGuardController,
    useLeaveGuard,
    useLeaveGuardController,
} from "./leave-guard";
export {
    type CalloutTone,
    calloutClass,
    NextStepCallout,
    type NextStepCalloutProps,
    RecordBanner,
    type RecordBannerProps,
} from "./next-step";
export { RecordCard, type RecordCardProps } from "./record-card";
export {
    RecordDiscardButton,
    type RecordFormController,
    RecordFormScope,
    type RecordFormState,
    RecordSaveButton,
    type RecordSaveButtonProps,
    UnsavedNote,
    type UseRecordFormOptions,
    useRecordForm,
    useRecordFormState,
    useRegisterRecordForm,
} from "./record-form";
export { RecordHeader, type RecordHeaderProps, type RecordMenuItem, RecordOverflowMenu } from "./record-header";
export * from "./record-layout";
export { RecordPage, type RecordPageProps } from "./record-page";
export { RecordPageSkeleton, type RecordPageSkeletonProps } from "./record-skeleton";
export { RecordLoadError, RecordNotFound, type RecordNotFoundProps } from "./record-states";
export { type RecordStat, RecordStats } from "./record-stats";
export { SettingRow, SettingRowGroup, type SettingRowProps } from "./setting-row";
