// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import {
	Button,
	Dialog,
	Input,
	Tooltip,
	useKumoToastManager,
} from "@cloudflare/kumo";
import {
	ArrowsClockwiseIcon,
	BookOpenTextIcon,
	CaretDownIcon,
	CaretLeftIcon,
	CaretRightIcon,
	CheckCircleIcon,
	EnvelopeIcon,
	GlobeHemisphereWestIcon,
	MagnifyingGlassIcon,
	PaperPlaneTiltIcon,
	PlusIcon,
	ShieldCheckIcon,
	TrayIcon,
	WarningCircleIcon,
	XIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Folders } from "shared/folders";
import DomainFilterCombobox from "~/components/DomainFilterCombobox";
import { queryKeys } from "~/queries/keys";
import { useCreateMailbox, useMailboxes } from "~/queries/mailboxes";
import api from "~/services/api";

interface DnsCheckState {
	checking: boolean;
	mxOk: boolean | null;
	spfOk: boolean | null;
	dmarcOk: boolean | null;
	lastChecked?: number;
}

type CapabilityFilter = "all" | "outbound" | "inbound";

function isOutboundReady(provider: string): boolean {
	const normalized = provider.trim().toLowerCase();
	return (
		normalized !== "" &&
		normalized !== "cloudflare" &&
		normalized !== "inbound" &&
		normalized !== "none"
	);
}

function formatProviderName(provider: string): string {
	const normalized = provider.trim().toLowerCase();
	if (normalized === "smtp2go") return "SMTP2GO";
	if (normalized === "resend") return "Resend";
	const resendMatch = normalized.match(/^resend(\d+)$/);
	if (resendMatch) return `Resend #${resendMatch[1]}`;
	if (normalized === "brevo") return "Brevo";
	if (normalized === "cloudflare") return "Cloudflare";
	return provider;
}

function DnsPill({
	label,
	ok,
	checking,
	tooltip,
}: {
	label: string;
	ok: boolean | null | undefined;
	checking: boolean | undefined;
	tooltip: string;
}) {
	const toneClass = checking
		? "border-kumo-line bg-kumo-recessed text-kumo-subtle"
		: ok
			? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
			: ok === false
				? "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-400"
				: "border-kumo-line bg-kumo-recessed text-kumo-subtle";

	return (
		<Tooltip content={tooltip} side="top" asChild>
			<span
				className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-none select-none ${toneClass}`}
			>
				{checking ? (
					<ArrowsClockwiseIcon size={11} className="animate-spin shrink-0" />
				) : ok ? (
					<CheckCircleIcon size={11} weight="fill" className="shrink-0" />
				) : ok === false ? (
					<WarningCircleIcon size={11} weight="fill" className="shrink-0" />
				) : (
					<span className="h-1.5 w-1.5 rounded-full bg-current opacity-50 shrink-0" />
				)}
				<span>{label}</span>
			</span>
		</Tooltip>
	);
}

export function meta() {
	return [{ title: "Domain Hub - Agentic Inbox" }];
}

export default function DomainsRoute() {
	const navigate = useNavigate();
	const toastManager = useKumoToastManager();
	const { data: mailboxes = [] } = useMailboxes();
	const createMailbox = useCreateMailbox();

	const { data: configData, isLoading: isConfigLoading } = useQuery({
		queryKey: queryKeys.config,
		queryFn: () => api.getConfig(),
		staleTime: 60_000,
	});

	const domains = configData?.domains ?? [];
	const defaultProvider = configData?.defaultProvider || "resend";
	const outboundProviders = configData?.outboundProviders || {};

	const [dnsStatuses, setDnsStatuses] = useState<Record<string, DnsCheckState>>(
		{},
	);
	const [isCheckingAll, setIsCheckingAll] = useState(false);

	// Search, filter & expansion state
	const [searchQuery, setSearchQuery] = useState("");
	const isSearchComposingRef = useRef(false);
	const [capabilityFilter, setCapabilityFilter] =
		useState<CapabilityFilter>("all");
	const [providerFilter, setProviderFilter] = useState<string>("all");
	const [expandedDomains, setExpandedDomains] = useState<Set<string>>(
		() => new Set(),
	);
	const [isGuideOpen, setIsGuideOpen] = useState(false);

	// Create mailbox state
	const [isCreateOpen, setIsCreateOpen] = useState(false);
	const [newPrefix, setNewPrefix] = useState("");
	const [selectedDomain, setSelectedDomain] = useState("");
	const [newName, setNewName] = useState("");
	const [isCreating, setIsCreating] = useState(false);
	const [createError, setCreateError] = useState<string | null>(null);

	// DNS Query helper using Cloudflare DNS-over-HTTPS
	const checkDomainDns = async (domain: string): Promise<DnsCheckState> => {
		let mxOk = false;
		let spfOk = false;
		let dmarcOk = false;

		try {
			const mxRes = await fetch(
				`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`,
				{ headers: { accept: "application/dns-json" } },
			);
			if (mxRes.ok) {
				const data = (await mxRes.json()) as {
					Answer?: Array<{ data: string }>;
				};
				const answers = data.Answer || [];
				mxOk = answers.some((ans) =>
					ans.data.toLowerCase().includes("cloudflare.net"),
				);
			}
		} catch {
			mxOk = false;
		}

		try {
			const txtRes = await fetch(
				`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=TXT`,
				{ headers: { accept: "application/dns-json" } },
			);
			if (txtRes.ok) {
				const data = (await txtRes.json()) as {
					Answer?: Array<{ data: string }>;
				};
				const answers = data.Answer || [];
				spfOk = answers.some((ans) => ans.data.toLowerCase().includes("v=spf1"));
			}
		} catch {
			spfOk = false;
		}

		try {
			const dmarcRes = await fetch(
				`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(`_dmarc.${domain}`)}&type=TXT`,
				{ headers: { accept: "application/dns-json" } },
			);
			if (dmarcRes.ok) {
				const data = (await dmarcRes.json()) as {
					Answer?: Array<{ data: string }>;
				};
				const answers = data.Answer || [];
				dmarcOk = answers.some((ans) =>
					ans.data.toLowerCase().includes("v=dmarc1"),
				);
			}
		} catch {
			dmarcOk = false;
		}

		return {
			checking: false,
			mxOk,
			spfOk,
			dmarcOk,
			lastChecked: Date.now(),
		};
	};

	const runSingleDnsCheck = async (domain: string) => {
		setDnsStatuses((prev) => ({
			...prev,
			[domain]: { checking: true, mxOk: null, spfOk: null, dmarcOk: null },
		}));
		const res = await checkDomainDns(domain);
		setDnsStatuses((prev) => ({ ...prev, [domain]: res }));
	};

	const runDnsChecks = async (domainList: string[]) => {
		if (domainList.length === 0) return;
		setIsCheckingAll(true);
		const initial: Record<string, DnsCheckState> = {};
		for (const d of domainList) {
			initial[d] = { checking: true, mxOk: null, spfOk: null, dmarcOk: null };
		}
		setDnsStatuses(initial);

		await Promise.all(
			domainList.map(async (d) => {
				const res = await checkDomainDns(d);
				setDnsStatuses((prev) => ({ ...prev, [d]: res }));
			}),
		);
		setIsCheckingAll(false);
	};

	useEffect(() => {
		if (domains.length > 0) {
			void runDnsChecks(domains);
		}
	}, [domains.join(",")]);

	const handleOpenCreateForDomain = (domain?: string) => {
		setSelectedDomain(domain || domains[0] || "");
		setNewPrefix("");
		setNewName("");
		setCreateError(null);
		setIsCreateOpen(true);
	};

	const handleCreateMailbox = async (e: React.FormEvent) => {
		e.preventDefault();
		const prefix = newPrefix.trim().toLowerCase();
		const domain = selectedDomain || domains[0];
		if (!prefix || !domain) {
			setCreateError("Please enter a username and select a domain.");
			return;
		}
		const email = `${prefix}@${domain}`;
		setIsCreating(true);
		setCreateError(null);
		try {
			const mailbox = await createMailbox.mutateAsync({
				email,
				name: newName.trim() || prefix,
			});
			toastManager.add({ title: "Mailbox created successfully" });
			setIsCreateOpen(false);
			navigate(`/mailbox/${mailbox.id}/emails/${Folders.INBOX}`);
		} catch (err) {
			setCreateError(
				err instanceof Error ? err.message : "Failed to create mailbox",
			);
		} finally {
			setIsCreating(false);
		}
	};

	const toggleExpanded = (domain: string) => {
		setExpandedDomains((prev) => {
			const next = new Set(prev);
			if (next.has(domain)) next.delete(domain);
			else next.add(domain);
			return next;
		});
	};

	// Precompute enriched domain rows
	const domainRows = useMemo(() => {
		const byDomain = new Map<string, typeof mailboxes>();
		for (const mb of mailboxes) {
			const atIdx = mb.email.lastIndexOf("@");
			if (atIdx < 0) continue;
			const dom = mb.email.slice(atIdx + 1).toLowerCase();
			const arr = byDomain.get(dom) || [];
			arr.push(mb);
			byDomain.set(dom, arr);
		}

		return domains.map((domain) => {
			const key = domain.toLowerCase();
			const provider = outboundProviders[domain] || outboundProviders[key] || defaultProvider;
			const outboundReady = isOutboundReady(provider);
			const domainMailboxes = byDomain.get(key) || [];
			const unreadCount = domainMailboxes.reduce(
				(sum, mb) => sum + (mb.unreadCount ?? 0),
				0,
			);
			return {
				domain,
				provider,
				providerLabel: formatProviderName(provider),
				outboundReady,
				mailboxes: domainMailboxes,
				unreadCount,
			};
		});
	}, [domains, mailboxes, outboundProviders, defaultProvider]);

	const stats = useMemo(() => {
		let outboundCount = 0;
		let inboundOnlyCount = 0;
		let domainsWithMailboxes = 0;
		const providers = new Set<string>();

		for (const row of domainRows) {
			if (row.outboundReady) outboundCount += 1;
			else inboundOnlyCount += 1;
			if (row.mailboxes.length > 0) domainsWithMailboxes += 1;
			providers.add(row.provider.toLowerCase());
		}

		return {
			totalDomains: domainRows.length,
			totalMailboxes: mailboxes.length,
			domainsWithMailboxes,
			outboundCount,
			inboundOnlyCount,
			providers: Array.from(providers).sort(),
		};
	}, [domainRows, mailboxes.length]);

	const filteredRows = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return domainRows.filter((row) => {
			if (capabilityFilter === "outbound" && !row.outboundReady) return false;
			if (capabilityFilter === "inbound" && row.outboundReady) return false;
			if (
				providerFilter !== "all" &&
				row.provider.toLowerCase() !== providerFilter
			) {
				return false;
			}
			if (q) {
				const matchesDomain = row.domain.toLowerCase().includes(q);
				const matchesProvider =
					row.provider.toLowerCase().includes(q) ||
					row.providerLabel.toLowerCase().includes(q);
				const matchesMailbox = row.mailboxes.some((mb) =>
					mb.email.toLowerCase().includes(q),
				);
				if (!matchesDomain && !matchesProvider && !matchesMailbox) return false;
			}
			return true;
		});
	}, [domainRows, capabilityFilter, providerFilter, searchQuery]);

	const hasActiveFilters =
		searchQuery.trim() !== "" ||
		capabilityFilter !== "all" ||
		providerFilter !== "all";

	const clearAllFilters = () => {
		setSearchQuery("");
		setCapabilityFilter("all");
		setProviderFilter("all");
	};

	return (
		<div className="min-h-screen bg-kumo-recessed pb-16">
			{/* Top Header */}
			<header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-kumo-line bg-kumo-base px-4 py-3 md:px-8">
				<div className="flex items-center gap-2.5 min-w-0">
					<button
						type="button"
						onClick={() => navigate("/")}
						className="flex items-center gap-1.5 text-sm text-kumo-subtle hover:text-kumo-default transition-colors cursor-pointer bg-transparent border-0 p-0 shrink-0"
					>
						<CaretLeftIcon size={16} />
						<span>Mailboxes</span>
					</button>
					<span className="text-kumo-line text-sm">/</span>
					<div className="flex items-center gap-2 min-w-0">
						<GlobeHemisphereWestIcon
							size={19}
							className="text-kumo-default shrink-0"
						/>
						<h1 className="text-base font-semibold text-kumo-default truncate">
							Domain Hub
						</h1>
					</div>
				</div>
				<div className="flex items-center gap-2 shrink-0">
					<Button
						variant="ghost"
						size="sm"
						icon={<BookOpenTextIcon size={15} />}
						onClick={() => setIsGuideOpen(true)}
					>
						<span className="hidden sm:inline">Onboarding Guide</span>
						<span className="sm:hidden">Guide</span>
					</Button>
					<Button
						variant="secondary"
						size="sm"
						icon={
							<ArrowsClockwiseIcon
								size={15}
								className={isCheckingAll ? "animate-spin" : ""}
							/>
						}
						onClick={() => runDnsChecks(domains)}
						disabled={isCheckingAll || domains.length === 0}
					>
						<span className="hidden sm:inline">
							{isCheckingAll ? "Checking DNS..." : "Refresh DNS"}
						</span>
						<span className="sm:hidden">DNS</span>
					</Button>
					{domains.length > 0 && (
						<Button
							variant="primary"
							size="sm"
							icon={<PlusIcon size={15} />}
							onClick={() => handleOpenCreateForDomain()}
						>
							<span className="hidden sm:inline">New Mailbox</span>
							<span className="sm:hidden">New</span>
						</Button>
					)}
				</div>
			</header>

			<main className="mx-auto max-w-6xl px-4 py-6 md:px-8 space-y-5">
				{/* Compact Summary KPI Strip */}
				<section
					aria-label="Domain metrics"
					className="grid grid-cols-2 gap-3 lg:grid-cols-4"
				>
					<div className="rounded-xl border border-kumo-line bg-kumo-base px-4 py-3 shadow-xs">
						<div className="flex items-center justify-between gap-2">
							<span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
								Total Domains
							</span>
							<GlobeHemisphereWestIcon
								size={16}
								className="text-kumo-subtle shrink-0"
							/>
						</div>
						<div className="mt-1.5 flex items-baseline gap-2">
							<span className="text-2xl font-bold text-kumo-default tabular-nums">
								{stats.totalDomains}
							</span>
							<span className="text-xs text-kumo-subtle truncate">
								Active in Worker
							</span>
						</div>
					</div>

					<div className="rounded-xl border border-kumo-line bg-kumo-base px-4 py-3 shadow-xs">
						<div className="flex items-center justify-between gap-2">
							<span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
								Active Mailboxes
							</span>
							<EnvelopeIcon size={16} className="text-kumo-subtle shrink-0" />
						</div>
						<div className="mt-1.5 flex items-baseline gap-2">
							<span className="text-2xl font-bold text-kumo-default tabular-nums">
								{stats.totalMailboxes}
							</span>
							<span className="text-xs text-kumo-subtle truncate">
								Across {stats.domainsWithMailboxes} domain
								{stats.domainsWithMailboxes === 1 ? "" : "s"}
							</span>
						</div>
					</div>

					<button
						type="button"
						onClick={() =>
							setCapabilityFilter((prev) =>
								prev === "outbound" ? "all" : "outbound",
							)
						}
						className={`rounded-xl border px-4 py-3 text-left shadow-xs transition-colors cursor-pointer ${
							capabilityFilter === "outbound"
								? "border-emerald-500/50 bg-kumo-base ring-1 ring-emerald-500/20"
								: "border-kumo-line bg-kumo-base hover:border-kumo-default/30"
						}`}
					>
						<div className="flex items-center justify-between gap-2">
							<span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
								Outbound-Ready
							</span>
							<PaperPlaneTiltIcon
								size={16}
								className="text-emerald-600 dark:text-emerald-400 shrink-0"
							/>
						</div>
						<div className="mt-1.5 flex items-baseline gap-2">
							<span className="text-2xl font-bold text-kumo-default tabular-nums">
								{stats.outboundCount}
							</span>
							<span className="text-xs text-kumo-subtle truncate">
								Dedicated relay
							</span>
						</div>
					</button>

					<button
						type="button"
						onClick={() =>
							setCapabilityFilter((prev) =>
								prev === "inbound" ? "all" : "inbound",
							)
						}
						className={`rounded-xl border px-4 py-3 text-left shadow-xs transition-colors cursor-pointer ${
							capabilityFilter === "inbound"
								? "border-kumo-brand/50 bg-kumo-base ring-1 ring-kumo-brand/20"
								: "border-kumo-line bg-kumo-base hover:border-kumo-default/30"
						}`}
					>
						<div className="flex items-center justify-between gap-2">
							<span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
								Inbound-Only
							</span>
							<TrayIcon size={16} className="text-kumo-subtle shrink-0" />
						</div>
						<div className="mt-1.5 flex items-baseline gap-2">
							<span className="text-2xl font-bold text-kumo-default tabular-nums">
								{stats.inboundOnlyCount}
							</span>
							<span className="text-xs text-kumo-subtle truncate">
								Catch-all routing
							</span>
						</div>
					</button>
				</section>

				{/* Search & Filter Toolbar */}
				<section
					aria-label="Filter domains"
					className="flex flex-col gap-2.5 rounded-xl border border-kumo-line bg-kumo-base p-3 shadow-xs md:flex-row md:items-center md:justify-between"
				>
					<div className="relative flex-1 min-w-0">
						<MagnifyingGlassIcon
							size={15}
							className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-kumo-subtle z-10"
						/>
						<Input
							aria-label="Search domains"
							placeholder="Search domain, provider, or mailbox..."
							size="sm"
							value={searchQuery}
							onChange={(e) => setSearchQuery(e.target.value)}
							onCompositionStart={() => {
								isSearchComposingRef.current = true;
							}}
							onCompositionEnd={(e) => {
								isSearchComposingRef.current = false;
								setSearchQuery(e.currentTarget.value);
							}}
							className="w-full pl-8 pr-8"
						/>
						{searchQuery && (
							<button
								type="button"
								onClick={() => setSearchQuery("")}
								aria-label="Clear domain search"
								className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-kumo-subtle hover:text-kumo-default hover:bg-kumo-tint transition-colors cursor-pointer bg-transparent border-0"
							>
								<XIcon size={14} />
							</button>
						)}
					</div>

					<div className="flex flex-wrap items-center gap-2 shrink-0">
						{/* Segmented Capability Filter */}
						<div
							role="group"
							aria-label="Filter by capability"
							className="inline-flex rounded-lg border border-kumo-line bg-kumo-recessed p-0.5 text-xs"
						>
							{(
								[
									{ id: "all", label: "All", count: stats.totalDomains },
									{
										id: "outbound",
										label: "Outbound",
										count: stats.outboundCount,
									},
									{
										id: "inbound",
										label: "Inbound-only",
										count: stats.inboundOnlyCount,
									},
								] as const
							).map((tab) => {
								const active = capabilityFilter === tab.id;
								return (
									<button
										key={tab.id}
										type="button"
										onClick={() => setCapabilityFilter(tab.id)}
										className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors cursor-pointer border-0 ${
											active
												? "bg-kumo-base font-semibold text-kumo-default shadow-2xs"
												: "bg-transparent text-kumo-subtle hover:text-kumo-default"
										}`}
									>
										<span>{tab.label}</span>
										<span className="tabular-nums opacity-75">
											{tab.count}
										</span>
									</button>
								);
							})}
						</div>

						{/* Provider Select */}
						{stats.providers.length > 1 && (
							<select
								aria-label="Filter by provider"
								value={providerFilter}
								onChange={(e) => setProviderFilter(e.target.value)}
								className="h-8 rounded-lg border border-kumo-line bg-kumo-base px-2.5 text-xs font-medium text-kumo-default focus:border-kumo-brand focus:outline-none cursor-pointer"
							>
								<option value="all">All providers</option>
								{stats.providers.map((p) => (
									<option key={p} value={p}>
										{formatProviderName(p)}
									</option>
								))}
							</select>
						)}

						{hasActiveFilters && (
							<button
								type="button"
								onClick={clearAllFilters}
								className="inline-flex items-center gap-1 rounded-lg border border-kumo-line bg-kumo-fill px-2.5 py-1.5 text-xs font-medium text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default transition-colors cursor-pointer"
							>
								<XIcon size={12} />
								<span>Clear</span>
							</button>
						)}
					</div>
				</section>

				{/* High-Density Domain Table */}
				<section
					aria-label="Configured domains list"
					className="overflow-hidden rounded-xl border border-kumo-line bg-kumo-base shadow-xs"
				>
					<div className="flex items-center justify-between gap-2 border-b border-kumo-line bg-kumo-recessed/60 px-4 py-2 text-xs text-kumo-subtle">
						<span className="font-medium tabular-nums">
							Showing {filteredRows.length} of {stats.totalDomains} domain
							{stats.totalDomains === 1 ? "" : "s"}
						</span>
						<span className="hidden sm:inline">
							Click any row to inspect DNS records &amp; mailboxes
						</span>
					</div>

					{isConfigLoading ? (
						<div className="p-10 text-center text-sm text-kumo-subtle">
							Loading domains configuration...
						</div>
					) : domains.length === 0 ? (
						<div className="p-10 text-center text-sm text-kumo-subtle">
							No domains configured in Worker environment.
						</div>
					) : filteredRows.length === 0 ? (
						<div className="flex flex-col items-center justify-center py-12 px-6 text-center">
							<GlobeHemisphereWestIcon
								size={36}
								weight="thin"
								className="text-kumo-subtle mb-2.5"
							/>
							<h3 className="text-sm font-semibold text-kumo-default mb-1">
								No domains match your filters
							</h3>
							<p className="text-xs text-kumo-subtle mb-4">
								Try clearing your search or switching capability/provider
								filters.
							</p>
							<Button
								variant="secondary"
								size="sm"
								icon={<XIcon size={13} />}
								onClick={clearAllFilters}
							>
								Clear filters
							</Button>
						</div>
					) : (
						<div
							tabIndex={0}
							role="region"
							aria-label="Domains table"
							className="overflow-x-auto"
						>
							<table className="w-full border-collapse text-left text-sm">
								<thead>
									<tr className="border-b border-kumo-line bg-kumo-recessed/40 text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
										<th scope="col" className="py-2.5 pl-4 pr-3">
											Domain
										</th>
										<th
											scope="col"
											className="hidden sm:table-cell py-2.5 px-3"
										>
											Routing / Provider
										</th>
										<th
											scope="col"
											className="hidden md:table-cell py-2.5 px-3"
										>
											DNS Health
										</th>
										<th scope="col" className="py-2.5 px-3 text-right">
											Mailboxes
										</th>
										<th
											scope="col"
											className="py-2.5 pl-3 pr-4 text-right w-40"
										>
											Actions
										</th>
									</tr>
								</thead>
								<tbody>
									{filteredRows.map((row) => {
										const dns = dnsStatuses[row.domain];
										const isExpanded = expandedDomains.has(row.domain);

										return (
											<Fragment key={row.domain}>
												<tr
													onClick={() => toggleExpanded(row.domain)}
													className={`group border-b border-kumo-line transition-colors cursor-pointer ${
														isExpanded
															? "bg-kumo-tint/60"
															: "hover:bg-kumo-tint/50"
													}`}
												>
													{/* Domain Cell */}
													<th
														scope="row"
														className="py-3 pl-4 pr-3 font-normal align-middle"
													>
														<div className="flex items-center gap-2.5 min-w-0">
															<span
																className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-kumo-subtle group-hover:text-kumo-default transition-colors"
																aria-hidden="true"
															>
																{isExpanded ? (
																	<CaretDownIcon size={14} weight="bold" />
																) : (
																	<CaretRightIcon size={14} weight="bold" />
																)}
															</span>
															<div className="min-w-0">
																<div className="font-semibold text-kumo-default truncate">
																	{row.domain}
																</div>
																{/* Mobile inline summary */}
																<div className="mt-1 flex flex-wrap items-center gap-1.5 sm:hidden">
																	<span
																		className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${
																			row.outboundReady
																				? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
																				: "bg-kumo-fill text-kumo-subtle"
																		}`}
																	>
																		{row.outboundReady
																			? row.providerLabel
																			: "Inbound-only"}
																	</span>
																</div>
															</div>
														</div>
													</th>

													{/* Routing / Provider Cell */}
													<td className="hidden sm:table-cell py-3 px-3 align-middle whitespace-nowrap">
														<div className="flex items-center gap-1.5">
															<span
																className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
																	row.outboundReady
																		? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
																		: "bg-kumo-fill text-kumo-subtle"
																}`}
															>
																<span
																	className={`h-1.5 w-1.5 rounded-full ${
																		row.outboundReady
																			? "bg-emerald-500"
																			: "bg-slate-400 dark:bg-slate-500"
																	}`}
																/>
																{row.outboundReady
																	? "Outbound"
																	: "Inbound-only"}
															</span>
															<span className="rounded-md border border-kumo-line bg-kumo-recessed px-1.5 py-0.5 text-[11px] font-medium text-kumo-subtle">
																{row.providerLabel}
															</span>
														</div>
													</td>

													{/* DNS Health Pills */}
													<td className="hidden md:table-cell py-3 px-3 align-middle whitespace-nowrap">
														<div className="flex items-center gap-1.5">
															<DnsPill
																label="MX"
																ok={dns?.mxOk}
																checking={dns?.checking}
																tooltip={
																	dns?.checking
																		? "Verifying MX records..."
																		: dns?.mxOk
																			? "MX: Cloudflare Email Routing active"
																			: "MX: Pending or not routed to Cloudflare"
																}
															/>
															<DnsPill
																label="SPF"
																ok={dns?.spfOk}
																checking={dns?.checking}
																tooltip={
																	dns?.checking
																		? "Verifying SPF record..."
																		: dns?.spfOk
																			? "SPF: v=spf1 configured"
																			: "SPF: Missing root v=spf1 TXT record"
																}
															/>
															<DnsPill
																label="DMARC"
																ok={dns?.dmarcOk}
																checking={dns?.checking}
																tooltip={
																	dns?.checking
																		? "Verifying DMARC record..."
																		: dns?.dmarcOk
																			? "DMARC: _dmarc policy active"
																			: "DMARC: Missing _dmarc TXT record"
																}
															/>
														</div>
													</td>

													{/* Mailbox Count */}
													<td className="py-3 px-3 align-middle text-right whitespace-nowrap">
														<div className="inline-flex items-center justify-end gap-1.5 tabular-nums">
															<span
																className={`text-xs font-medium ${
																	row.mailboxes.length > 0
																		? "text-kumo-default"
																		: "text-kumo-subtle"
																}`}
															>
																{row.mailboxes.length}
															</span>
															{row.unreadCount > 0 && (
																<span className="rounded-full bg-kumo-brand px-1.5 py-0.5 text-[10px] font-semibold text-white">
																	{row.unreadCount}
																</span>
															)}
														</div>
													</td>

													{/* Row Actions */}
													<td
														className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap"
														onClick={(e) => e.stopPropagation()}
													>
														<div className="inline-flex items-center justify-end gap-1">
															<Tooltip
																content={`View inbox for ${row.domain}`}
																side="top"
																asChild
															>
																<Button
																	variant="ghost"
																	size="sm"
																	onClick={() =>
																		navigate(
																			`/all/emails/${Folders.INBOX}?domain=${encodeURIComponent(row.domain)}`,
																		)
																	}
																>
																	Inbox
																</Button>
															</Tooltip>
															<Tooltip
																content={`New mailbox on ${row.domain}`}
																side="top"
																asChild
															>
																<Button
																	variant="secondary"
																	size="sm"
																	shape="square"
																	icon={<PlusIcon size={14} />}
																	aria-label={`New mailbox on ${row.domain}`}
																	onClick={() =>
																		handleOpenCreateForDomain(row.domain)
																	}
																/>
															</Tooltip>
														</div>
													</td>
												</tr>

												{/* Expandable Detail Drawer Row */}
												{isExpanded && (
													<tr className="border-b border-kumo-line bg-kumo-recessed/70">
														<td colSpan={5} className="px-4 py-4 md:px-10">
															<div className="space-y-4">
																{/* Detail Header */}
																<div className="flex flex-wrap items-center justify-between gap-2">
																	<div className="text-xs text-kumo-subtle flex flex-wrap items-center gap-x-3 gap-y-1">
																		<span>
																			Inbound:{" "}
																			<strong className="font-medium text-kumo-default">
																				Catch-all →{" "}
																				<code className="font-mono text-[11px]">
																					agentic-inbox
																				</code>
																			</strong>
																		</span>
																		<span aria-hidden="true">·</span>
																		<span>
																			Outbound:{" "}
																			<strong className="font-medium text-kumo-default">
																				{row.outboundReady
																					? `${row.providerLabel} relay`
																					: "Cloudflare (Inbound-only)"}
																			</strong>
																		</span>
																		{dns?.lastChecked && (
																			<>
																				<span aria-hidden="true">·</span>
																				<span>
																					DNS checked{" "}
																					{new Date(
																						dns.lastChecked,
																					).toLocaleTimeString()}
																				</span>
																			</>
																		)}
																	</div>
																	<Button
																		variant="ghost"
																		size="sm"
																		icon={
																			<ArrowsClockwiseIcon
																				size={13}
																				className={
																					dns?.checking ? "animate-spin" : ""
																				}
																			/>
																		}
																		disabled={dns?.checking}
																		onClick={() =>
																			void runSingleDnsCheck(row.domain)
																		}
																	>
																		Re-check DNS
																	</Button>
																</div>

																{/* DNS Records Breakdown */}
																<div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
																	<div className="flex items-center gap-2.5 rounded-lg border border-kumo-line bg-kumo-base px-3 py-2 text-xs">
																		{dns?.checking ? (
																			<ArrowsClockwiseIcon
																				size={15}
																				className="animate-spin text-kumo-subtle shrink-0"
																			/>
																		) : dns?.mxOk ? (
																			<CheckCircleIcon
																				size={15}
																				weight="fill"
																				className="text-emerald-500 shrink-0"
																			/>
																		) : dns?.mxOk === false ? (
																			<WarningCircleIcon
																				size={15}
																				weight="fill"
																				className="text-amber-500 shrink-0"
																			/>
																		) : (
																			<div className="h-3 w-3 rounded-full bg-kumo-line shrink-0" />
																		)}
																		<div className="min-w-0 flex-1 truncate">
																			<span className="font-semibold text-kumo-default">
																				MX:{" "}
																			</span>
																			<span className="text-kumo-subtle">
																				{dns?.checking
																					? "Verifying..."
																					: dns?.mxOk
																						? "Cloudflare Email Routing"
																						: "Pending / Not routed"}
																			</span>
																		</div>
																	</div>

																	<div className="flex items-center gap-2.5 rounded-lg border border-kumo-line bg-kumo-base px-3 py-2 text-xs">
																		{dns?.checking ? (
																			<ArrowsClockwiseIcon
																				size={15}
																				className="animate-spin text-kumo-subtle shrink-0"
																			/>
																		) : dns?.spfOk ? (
																			<CheckCircleIcon
																				size={15}
																				weight="fill"
																				className="text-emerald-500 shrink-0"
																			/>
																		) : dns?.spfOk === false ? (
																			<WarningCircleIcon
																				size={15}
																				weight="fill"
																				className="text-amber-500 shrink-0"
																			/>
																		) : (
																			<div className="h-3 w-3 rounded-full bg-kumo-line shrink-0" />
																		)}
																		<div className="min-w-0 flex-1 truncate">
																			<span className="font-semibold text-kumo-default">
																				SPF:{" "}
																			</span>
																			<span className="text-kumo-subtle">
																				{dns?.checking
																					? "Verifying..."
																					: dns?.spfOk
																						? "v=spf1 configured"
																						: "Missing SPF record"}
																			</span>
																		</div>
																	</div>

																	<div className="flex items-center gap-2.5 rounded-lg border border-kumo-line bg-kumo-base px-3 py-2 text-xs">
																		{dns?.checking ? (
																			<ArrowsClockwiseIcon
																				size={15}
																				className="animate-spin text-kumo-subtle shrink-0"
																			/>
																		) : dns?.dmarcOk ? (
																			<CheckCircleIcon
																				size={15}
																				weight="fill"
																				className="text-emerald-500 shrink-0"
																			/>
																		) : dns?.dmarcOk === false ? (
																			<WarningCircleIcon
																				size={15}
																				weight="fill"
																				className="text-amber-500 shrink-0"
																			/>
																		) : (
																			<div className="h-3 w-3 rounded-full bg-kumo-line shrink-0" />
																		)}
																		<div className="min-w-0 flex-1 truncate">
																			<span className="font-semibold text-kumo-default">
																				DMARC:{" "}
																			</span>
																			<span className="text-kumo-subtle">
																				{dns?.checking
																					? "Verifying..."
																					: dns?.dmarcOk
																						? "_dmarc policy active"
																						: "Missing _dmarc TXT"}
																			</span>
																		</div>
																	</div>
																</div>

																{/* Mailboxes on this domain */}
																<div>
																	<div className="flex items-center justify-between mb-2">
																		<span className="text-[11px] font-semibold uppercase tracking-wider text-kumo-subtle">
																			Mailboxes ({row.mailboxes.length})
																		</span>
																		<Button
																			variant="secondary"
																			size="sm"
																			icon={<PlusIcon size={13} />}
																			onClick={() =>
																				handleOpenCreateForDomain(row.domain)
																			}
																		>
																			Add Mailbox
																		</Button>
																	</div>
																	{row.mailboxes.length === 0 ? (
																		<div className="rounded-lg border border-dashed border-kumo-line bg-kumo-base px-4 py-3 text-center text-xs text-kumo-subtle">
																			No mailboxes created on {row.domain} yet.
																		</div>
																	) : (
																		<div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
																			{row.mailboxes.map((mb) => (
																				<Link
																					key={mb.id}
																					to={`/mailbox/${mb.id}/emails/${Folders.INBOX}`}
																					className="flex items-center justify-between gap-2 rounded-lg border border-kumo-line bg-kumo-base px-3 py-2 text-xs text-kumo-default no-underline transition-colors hover:border-kumo-default/40 hover:bg-kumo-tint"
																				>
																					<div className="min-w-0 flex-1 truncate">
																						<div className="font-medium truncate">
																							{mb.email}
																						</div>
																						<div className="text-[11px] text-kumo-subtle truncate tabular-nums">
																							{mb.inboxCount ?? 0} conversation
																							{mb.inboxCount === 1 ? "" : "s"}
																						</div>
																					</div>
																					{mb.unreadCount != null &&
																						mb.unreadCount > 0 && (
																							<span className="shrink-0 rounded-full bg-kumo-brand px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
																								{mb.unreadCount}
																							</span>
																						)}
																				</Link>
																			))}
																		</div>
																	)}
																</div>
															</div>
														</td>
													</tr>
												)}
											</Fragment>
										);
									})}
								</tbody>
							</table>
						</div>
					)}
				</section>
			</main>

			{/* Automated Domain Onboarding Guide Dialog (collapsed out of main flow) */}
			<Dialog.Root open={isGuideOpen} onOpenChange={setIsGuideOpen}>
				<Dialog size="lg" className="p-6">
					<div className="flex items-center gap-2 mb-1.5">
						<ShieldCheckIcon size={20} className="text-kumo-default" />
						<Dialog.Title className="text-base font-semibold">
							Automated Domain Onboarding Guide
						</Dialog.Title>
					</div>
					<Dialog.Description className="text-sm text-kumo-subtle mb-5">
						Adding a new domain to Agentic Inbox is automated via API. Review
						the 4-step pre-flight checklist:
					</Dialog.Description>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="rounded-lg border border-kumo-line bg-kumo-recessed p-4 space-y-2">
							<div className="flex items-center gap-2 text-xs font-bold text-kumo-default">
								<span className="flex h-5 w-5 items-center justify-center rounded-full bg-kumo-fill text-xs font-bold">
									1
								</span>
								<span>Registrar Nameservers</span>
							</div>
							<p className="text-xs text-kumo-subtle leading-relaxed">
								Point domain NS to Cloudflare:
								<code className="mt-1 block font-mono text-[11px] text-kumo-default">
									bob.ns.cloudflare.com
								</code>
								<code className="block font-mono text-[11px] text-kumo-default">
									meiling.ns.cloudflare.com
								</code>
							</p>
						</div>

						<div className="rounded-lg border border-kumo-line bg-kumo-recessed p-4 space-y-2">
							<div className="flex items-center gap-2 text-xs font-bold text-kumo-default">
								<span className="flex h-5 w-5 items-center justify-center rounded-full bg-kumo-fill text-xs font-bold">
									2
								</span>
								<span>Cloudflare API Token</span>
							</div>
							<p className="text-xs text-kumo-subtle leading-relaxed">
								Token requires 2 permissions:
								<span className="mt-1 block text-kumo-default font-medium">
									Zone:DNS:Edit
								</span>
								<span className="block text-kumo-default font-medium">
									Zone:Email Routing:Edit
								</span>
							</p>
						</div>

						<div className="rounded-lg border border-kumo-line bg-kumo-recessed p-4 space-y-2">
							<div className="flex items-center gap-2 text-xs font-bold text-kumo-default">
								<span className="flex h-5 w-5 items-center justify-center rounded-full bg-kumo-fill text-xs font-bold">
									3
								</span>
								<span>Outbound Provider</span>
							</div>
							<p className="text-xs text-kumo-subtle leading-relaxed">
								Add domain in Resend or SMTP2GO. Resend DKIM records are
								automatically created in Cloudflare DNS by our script.
							</p>
						</div>

						<div className="rounded-lg border border-kumo-line bg-kumo-recessed p-4 space-y-2">
							<div className="flex items-center gap-2 text-xs font-bold text-kumo-default">
								<span className="flex h-5 w-5 items-center justify-center rounded-full bg-kumo-fill text-xs font-bold">
									4
								</span>
								<span>Worker Deployment</span>
							</div>
							<p className="text-xs text-kumo-subtle leading-relaxed">
								Worker environment variables{" "}
								<code className="font-mono text-[11px]">DOMAINS</code> and{" "}
								<code className="font-mono text-[11px]">
									OUTBOUND_PROVIDER_BY_DOMAIN
								</code>{" "}
								update seamlessly.
							</p>
						</div>
					</div>

					<div className="flex justify-end pt-5">
						<Dialog.Close
							render={(props) => (
								<Button {...props} variant="secondary" size="sm">
									Close
								</Button>
							)}
						/>
					</div>
				</Dialog>
			</Dialog.Root>

			{/* Create Mailbox Dialog */}
			<Dialog.Root open={isCreateOpen} onOpenChange={setIsCreateOpen}>
				<Dialog size="sm" className="p-6">
					<Dialog.Title className="text-base font-semibold mb-4">
						Create New Mailbox
					</Dialog.Title>
					<form onSubmit={handleCreateMailbox} className="space-y-4">
						<div>
							<label className="block text-xs font-semibold uppercase tracking-wider text-kumo-subtle mb-1.5">
								Email Address
							</label>
							<div className="flex items-center gap-2">
								<div className="flex-1 min-w-0">
									<Input
										placeholder="e.g. contact"
										size="sm"
										value={newPrefix}
										onChange={(e) => setNewPrefix(e.target.value)}
										required
									/>
								</div>
								<span className="text-kumo-subtle font-mono">@</span>
								<div className="w-48 min-w-0">
									<DomainFilterCombobox
										domains={domains}
										value={selectedDomain}
										onChange={(val) => setSelectedDomain(val)}
										includeAll={false}
										ariaLabel="Domain"
										align="right"
									/>
								</div>
							</div>
						</div>

						<div>
							<label className="block text-xs font-semibold uppercase tracking-wider text-kumo-subtle mb-1.5">
								Display Name (Optional)
							</label>
							<Input
								placeholder="e.g. Contact Support"
								size="sm"
								value={newName}
								onChange={(e) => setNewName(e.target.value)}
							/>
						</div>

						{createError && (
							<p className="text-xs text-kumo-destructive">{createError}</p>
						)}

						<div className="flex justify-end gap-2 pt-2">
							<Dialog.Close
								render={(props) => (
									<Button
										{...props}
										variant="secondary"
										size="sm"
										disabled={isCreating}
									>
										Cancel
									</Button>
								)}
							/>
							<Button
								type="submit"
								variant="primary"
								size="sm"
								loading={isCreating}
							>
								Create Mailbox
							</Button>
						</div>
					</form>
				</Dialog>
			</Dialog.Root>
		</div>
	);
}
