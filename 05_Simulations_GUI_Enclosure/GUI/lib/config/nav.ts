import { Activity, AudioWaveform, Cable, Cpu, Database, Gauge, Network, Settings, SlidersHorizontal, Thermometer, ThermometerSun, Waypoints, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  short: string;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: Gauge, short: "OVR" },
  { href: "/signals", label: "Signal Analysis", icon: Activity, short: "SIG" },
  { href: "/filtering", label: "Digital Filtering", icon: AudioWaveform, short: "DSP" },
  { href: "/thermal", label: "Thermal Monitoring", icon: Thermometer, short: "THM" },
  { href: "/calibration", label: "Sensor Calibration", icon: ThermometerSun, short: "CAL" },
  { href: "/can", label: "CAN FD Analyzer", icon: Waypoints, short: "CAN" },
  { href: "/ethernet", label: "Ethernet Monitor", icon: Network, short: "ETH" },
  { href: "/gpio", label: "AUX / Logic Analyzer", icon: Cable, short: "AUX" },
  { href: "/recordings", label: "Recordings & Playback", icon: Database, short: "REC" },
  { href: "/diagnostics", label: "System Diagnostics", icon: Cpu, short: "DIA" },
  { href: "/settings", label: "Settings", icon: Settings, short: "SET" },
];

export { SlidersHorizontal };
