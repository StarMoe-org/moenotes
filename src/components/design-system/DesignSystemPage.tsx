"use client";

import { useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import Slider from "@mui/material/Slider";
import Snackbar from "@mui/material/Snackbar";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import AccentColorPicker, { buildAccentCatalogue } from "@/components/shared/AccentColorPicker";
import Modal from "@/components/shared/Modal";
import SectionHeading from "@/components/shared/SectionHeading";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import type { ThemeBandColor } from "@/lib/masterdata/build-settings";
import { useAssetUrl } from "@/lib/servers/use-content-server";
import { useSettings } from "@/lib/settings/use-settings";
import type { ColorScheme, UiDensity } from "@/types/settings";
import FoundationSection from "./FoundationSection";

interface Props {
  locale: AppLocale;
  bands: ThemeBandColor[];
}

export default function DesignSystemPage({ locale, bands }: Props) {
  const { settings, updateSettings } = useSettings();
  const [dialog, setDialog] = useState(false);
  const [saved, setSaved] = useState(false);
  const assetUrl = useAssetUrl();
  const defaultLabel = t(locale, "settings.accent.default");
  const catalogue = useMemo(() => buildAccentCatalogue({ defaultLabel, bands, resolveAssetUrl: assetUrl }), [defaultLabel, bands, assetUrl]);
  const label = (key: string) => t(locale, `designSystem.${key}`);

  return (
    <div className="space-y-6">
      <h1 className="text-heading">{label("title")}</h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section>
          <SectionHeading title={t(locale, "settings.accent.title")} />
          <AccentColorPicker label={t(locale, "settings.accent.title")} catalogue={catalogue} value={settings.accentColor}
            onChange={accentColor => updateSettings({ accentColor })} />
        </section>
        <section className="space-y-3">
          <SectionHeading title={t(locale, "settings.tabs.appearance")} />
          <ToggleButtonGroup size="small" exclusive value={settings.colorScheme} aria-label={t(locale, "settings.colorScheme")}
            onChange={(_, colorScheme: ColorScheme | null) => colorScheme && updateSettings({ colorScheme })}>
            {(["system", "light", "dark"] as const).map(mode => <ToggleButton value={mode} key={mode}>{t(locale, `settings.options.${mode}`)}</ToggleButton>)}
          </ToggleButtonGroup>
          <div>
            <ToggleButtonGroup size="small" exclusive value={settings.density} aria-label={t(locale, "settings.density.title")}
              onChange={(_, density: UiDensity | null) => density && updateSettings({ density })}>
              {(["comfortable", "compact"] as const).map(size => <ToggleButton value={size} key={size}>{t(locale, `settings.density.${size}`)}</ToggleButton>)}
            </ToggleButtonGroup>
          </div>
          <div className="flex flex-wrap gap-2">
            {(["primary", "secondary", "success", "warning", "error"] as const).map(color => (
              <span className="rounded px-2 py-1 text-sm" key={color} style={{ color: `var(--on-${color})`, background: `var(--${color})` }}>{label(`roles.${color}`)}</span>
            ))}
          </div>
        </section>
        <section className="space-y-3">
          <SectionHeading title={label("sections.inputs")} />
          <TextField label={label("inputsList.label")} fullWidth />
          <div>
            <FormControlLabel control={<Checkbox defaultChecked />} label={label("selectionList.checkbox")} />
            <FormControlLabel control={<Switch />} label={label("selectionList.switchLabel")} />
          </div>
          <Slider defaultValue={35} aria-label={label("selectionList.slider")} />
        </section>
        <section className="space-y-3">
          <SectionHeading title={label("sections.buttons")} />
          <div className="flex flex-wrap gap-2">
            <Button variant="contained" onClick={() => setDialog(true)}>{label("containersList.openDialog")}</Button>
            <Button onClick={() => setSaved(true)}>{label("feedbackList.showSnackbar")}</Button>
            <Button disabled>{label("buttonsList.disabled")}</Button>
          </div>
          <LinearProgress variant="determinate" value={60} aria-label={label("feedbackList.progress")} />
          <Alert severity="error">{label("feedbackList.alertError")}</Alert>
        </section>
      </div>
      <section>
        <SectionHeading title={label("sections.foundation")} />
        <FoundationSection locale={locale} />
      </section>
      <Modal isOpen={dialog} onClose={() => setDialog(false)} size="sm" title={label("containersList.dialogTitle")} closeLabel={t(locale, "modal.close")}>
        <p>{label("containersList.dialogBody")}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setDialog(false)}>{label("containersList.cancel")}</Button>
          <Button color="error" onClick={() => setDialog(false)}>{label("containersList.confirm")}</Button>
        </div>
      </Modal>
      <Snackbar open={saved} autoHideDuration={3000} onClose={() => setSaved(false)} message={label("feedbackList.snackbarText")} />
    </div>
  );
}
