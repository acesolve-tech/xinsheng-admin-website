"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftRightIcon, BookCheckIcon, BookOpenIcon, BookTextIcon, Building2Icon, CoinsIcon, FactoryIcon, FlagIcon, FlameIcon, FlaskConicalIcon, Grid3x3Icon, HistoryIcon, LandmarkIcon, LayersIcon, ListChecksIcon, ListTreeIcon, LogOutIcon, NotebookPenIcon, PackageCheckIcon, PackageIcon, ScaleIcon, TrendingUpIcon, UsersIcon, type LucideIcon } from "lucide-react";

import { roleLabel, useAuth } from "@/components/auth-provider";
import { LanguageSwitch } from "@/components/language-provider";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { signOutAndClear } from "@/lib/firebase";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type NavLink = { title: string; url: string; icon: LucideIcon };

/** Add new pages here, under a section. The header title also comes from this list.
 * Labels stay Indonesian here (they are the lib/i18n keys) and are translated where shown. */
export const nav: { label: string; items: NavLink[] }[] = [
  {
    label: "Keuangan",
    items: [
      { title: "Daftar akun", url: "/accounts", icon: BookOpenIcon },
      { title: "Baris laporan", url: "/report-lines", icon: ListTreeIcon },
      { title: "Saldo awal", url: "/opening-balances", icon: FlagIcon },
      { title: "Buku bank", url: "/bank", icon: LandmarkIcon },
      { title: "Jurnal buku bank", url: "/bank-journal", icon: BookCheckIcon },
      { title: "Jurnal umum", url: "/journals", icon: NotebookPenIcon },
      { title: "Buku besar", url: "/ledger", icon: BookTextIcon },
      { title: "Neraca saldo", url: "/trial-balance", icon: ListChecksIcon },
    ],
  },
  {
    label: "Gudang",
    items: [
      { title: "Stok bahan baku", url: "/inventory", icon: PackageIcon },
      { title: "Extruder", url: "/extruder", icon: FlameIcon },
      { title: "Loom", url: "/loom", icon: Grid3x3Icon },
      { title: "Laminasi", url: "/laminasi", icon: LayersIcon },
      { title: "Packing", url: "/packing", icon: PackageCheckIcon },
      { title: "Riwayat stok", url: "/inventory-movements", icon: ArrowLeftRightIcon },
      { title: "Nilai persediaan", url: "/inventory-value", icon: CoinsIcon },
      { title: "Departemen", url: "/departments", icon: Building2Icon },
    ],
  },
  {
    label: "Laporan",
    items: [
      { title: "HPP bulanan", url: "/cogs", icon: FactoryIcon },
      { title: "Neraca", url: "/balance-sheet", icon: ScaleIcon },
      { title: "Laba rugi", url: "/profit-loss", icon: TrendingUpIcon },
    ],
  },
  {
    label: "Admin",
    items: [
      { title: "Pengguna", url: "/users", icon: UsersIcon },
      { title: "Riwayat perubahan", url: "/logs", icon: HistoryIcon },
      { title: "Data uji", url: "/test-data", icon: FlaskConicalIcon },
    ],
  },
];

export const pageTitle = (pathname: string) => {
  const title = nav.flatMap((s) => s.items).find((i) => i.url === pathname)?.title;
  return title && t(title);
};

// Styles from @shadcn-space/sidebar-01.
const itemClass =
  "h-9 cursor-pointer rounded-md px-3 py-2 text-sm font-medium transition-colors";

export function AppSidebar(props: React.ComponentProps<typeof Sidebar>) {
  const pathname = usePathname();
  const { user, role } = useAuth();
  // On a phone the menu is a sheet over the page: close it once a page is chosen.
  const { isMobile, setOpenMobile } = useSidebar();
  const close = () => isMobile && setOpenMobile(false);

  return (
    <Sidebar
      className="h-full px-0 [&_[data-slot=sidebar-inner]]:h-full"
      {...props}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-0">
        <SidebarHeader className="px-4">
          <Link
            href="/accounts"
            onClick={close}
            className="flex items-center gap-0 text-xl font-semibold italic"
          >
            <Logo className="text-black bg-transparent text-3xl p-0 m-0 h-14 w-6.5" />
            insheng
          </Link>
        </SidebarHeader>
        <SidebarContent className="overflow-hidden">
          <ScrollArea className="h-full">
            <div className="px-4 pb-10">
              {nav.map((section) => (
                <SidebarGroup key={t(section.label)} className="p-0 pt-5 first:pt-0">
                  <SidebarGroupLabel className="p-0 text-xs font-semibold tracking-wide text-brand uppercase">
                    {t(section.label)}
                  </SidebarGroupLabel>
                  <SidebarMenu>
                    {section.items.map((item) => {
                      const active = pathname === item.url;
                      return (
                        <SidebarMenuItem key={item.url}>
                          <SidebarMenuButton
                            isActive={active}
                            className={cn(itemClass, active && "bg-primary! text-primary-foreground!")}
                            render={<Link href={item.url} onClick={close} />}
                          >
                            <item.icon />
                            {t(item.title)}
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroup>
              ))}
              <LanguageSwitch className="pt-6" />
            </div>
          </ScrollArea>
        </SidebarContent>
      </div>
      <SidebarFooter className="flex-row items-center gap-2 border-t p-2">
        <div className="min-w-0 flex-1 px-3 leading-tight">
          <p className="truncate text-sm font-bold" title={user?.email ?? ""}>
            {user?.email}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {t(roleLabel(role))}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 scale-90 text-muted-foreground cursor-pointer hover:bg-destructive/10 hover:text-destructive"
          onClick={() => signOutAndClear().catch((err) => toast.error(err.message))}
          aria-label={t("akun::Keluar")}
          title={t("akun::Keluar")}
        >
          <LogOutIcon className="size-4" />
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}
