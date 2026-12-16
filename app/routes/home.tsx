// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import {
	Button,
	Dialog,
	Input,
	Loader,
	Pagination,
	Text,
	useKumoToastManager,
} from "@cloudflare/kumo";
import {
	CaretRightIcon,
	EnvelopeIcon,
	EnvelopeOpenIcon,
	FunnelSimpleIcon,
	GlobeHemisphereWestIcon,
	MagnifyingGlassIcon,
	PlusIcon,
	StarIcon,
	TrashIcon,
	XIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
	Link as RouterLink,
	useLocation,
	useNavigate,
	useSearchParams,
} from "react-router";
import DomainFilterCombobox, {
	type DomainOption,
} from "~/components/DomainFilterCombobox";
import { queryKeys } from "~/queries/keys";
import {
	useCreateMailbox,
	useDeleteMailbox,
	useMailboxes,
} from "~/queries/mailboxes";
import api from "~/services/api";

const MAILBOX_PAGE_SIZE = 10;

export function meta() {
	return [{ title: "Agentic Inbox" }];
}

export default function HomeRoute() {
	const toastManager = useKumoToastManager();
	const navigate = useNavigate();
	const location = useLocation();
	const [searchParams, setSearchParams] = useSearchParams();
	const [emailSearch, setEmailSearch] = useState("");
	const {
		data: mailboxes = [],
		refetch: refetchMailboxes,
		isFetched: mailboxesFetched,
	} = useMailboxes();
	const createMailbox = useCreateMailbox();
	const deleteMailbox = useDeleteMailbox();

	useEffect(() => {
		if (typeof window !== "undefined") {
			const current = `${location.pathname}${location.search}`;
			sessionStorage.setItem("last_mailboxes_url", current);
		}
	}, [location.pathname, location.search]);

	const { data: configData } = useQuery({
		queryKey: queryKeys.config,
		queryFn: () => api.getConfig(),
		staleTime: Infinity, // config rarely changes
	});

	const domains = configData?.domains ?? [];
	const emailAddresses = configData?.emailAddresses ?? [];

	const [isCreateOpen, setIsCreateOpen] = useState(false);
	const [newPrefix, setNewPrefix] = useState("");
	const [selectedDomain, setSelectedDomain] = useState("");
	const [newName, setNewName] = useState("");
	const domainFilter = searchParams.get("domain") || "all";
	const mailboxSearch = searchParams.get("mailbox") || "";
	const [mailboxInput, setMailboxInput] = useState(mailboxSearch);
	const isMailboxComposingRef = useRef(false);
	const isEmailComposingRef = useRef(false);

	useEffect(() => {
		setMailboxInput(mailboxSearch);
	}, [mailboxSearch]);

	const setMailboxFilter = (key: "domain" | "mailbox", value: string) => {
		const params = new URLSearchParams(searchParams);
		params.delete("page");
		if (!value || (key === "domain" && value === "all")) params.delete(key);
		else params.set(key, value);
		setSearchParams(params, { replace: key === "mailbox" });
	};

	useEffect(() => {
		if (isMailboxComposingRef.current) return;
		const timer = setTimeout(() => {
			if (mailboxInput !== mailboxSearch) {
				setMailboxFilter("mailbox", mailboxInput);
			}
		}, 300);
		return () => clearTimeout(timer);
	}, [mailboxInput, mailboxSearch]);

	const pageValue = Number(searchParams.get("page"));
	const mailboxPage =
		Number.isSafeInteger(pageValue) && pageValue > 0 ? pageValue : 1;
	const setMailboxPage = (page: number) => {
		const params = new URLSearchParams(searchParams);
		if (page <= 1) params.delete("page");
		else params.set("page", String(page));
		setSearchParams(params);
	};

	const hasActiveFilters = Boolean(
		mailboxSearch.trim() ||
			mailboxInput.trim() ||
			domainFilter !== "all" ||
			emailSearch.trim() ||
			mailboxPage > 1,
	);

	const handleResetHome = () => {
		setMailboxInput("");
		setEmailSearch("");
		setSearchParams(new URLSearchParams(), { replace: true });
		navigate("/", { replace: true });
		if (typeof window !== "undefined") {
			sessionStorage.setItem("last_mailboxes_url", "/");
		}
	};

	const [isCreating, setIsCreating] = useState(false);
	const [createError, setCreateError] = useState<string | null>(null);
	const [isDeleteOpen, setIsDeleteOpen] = useState(false);
	const [mailboxToDelete, setMailboxToDelete] = useState<{
		id: string;
		email: string;
	} | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);

	// Set default domain when config loads
	useEffect(() => {
		if (domains.length > 0 && !selectedDomain) {
			setSelectedDomain(domains[0]);
		}
	}, [domains, selectedDomain]);

	// Auto-create mailboxes from config (run once when both data sources are ready)
	const autoCreateDone = useRef(false);
	useEffect(() => {
		if (autoCreateDone.current) return;
		if (emailAddresses.length === 0 || !mailboxesFetched) return;
		const existingEmails = new Set(
			mailboxes.map((m) => m.email.toLowerCase()),
		);
		const toCreate = emailAddresses.filter(
			(addr) => !existingEmails.has(addr.toLowerCase()),
		);
		if (toCreate.length === 0) {
			autoCreateDone.current = true;
			return;
		}
		autoCreateDone.current = true;
		let cancelled = false;
		Promise.all(
			toCreate.map((addr) => {
				const localPart = addr.split("@")[0] || addr;
				return api.createMailbox(addr, localPart).catch(() => {});
			}),
		).then(() => {
			if (!cancelled) refetchMailboxes();
		});
		return () => {
			cancelled = true;
		};
	}, [emailAddresses, mailboxes, mailboxesFetched, refetchMailboxes]);

	const handleCreate = async (e: FormEvent) => {
		e.preventDefault();
		setCreateError(null);
		if (!newPrefix || !selectedDomain) {
			setCreateError("Please fill in all fields");
			return;
		}
		const email = `${newPrefix}@${selectedDomain}`;
		const name = newName || newPrefix;
		setIsCreating(true);
		try {
			await createMailbox.mutateAsync({ email, name });
			toastManager.add({ title: "Mailbox created successfully!" });
			setIsCreateOpen(false);
			setNewPrefix("");
			setNewName("");
		} catch (err: unknown) {
			const message =
				(err instanceof Error ? err.message : null) ||
				"Failed to create mailbox";
			setCreateError(message);
		} finally {
			setIsCreating(false);
		}
	};

	const handleDelete = async () => {
		if (!mailboxToDelete) return;
		setIsDeleting(true);
		try {
			await deleteMailbox.mutateAsync(mailboxToDelete.id);
			toastManager.add({ title: "Mailbox deleted" });
			setIsDeleteOpen(false);
			setMailboxToDelete(null);
		} catch {
			toastManager.add({
				title: "Failed to delete mailbox",
				variant: "error",
			});
		} finally {
			setIsDeleting(false);
		}
	};

	const isConfigured = emailAddresses.length > 0;
	const accounts = useMemo(() => {
		const mailboxByEmail = new Map(
			mailboxes.map((mailbox) => [mailbox.email.toLowerCase(), mailbox]),
		);
		return isConfigured
			? emailAddresses.map((addr) => ({
					id: addr,
					email: addr,
					name: addr.split("@")[0] || addr,
					unreadCount:
						mailboxByEmail.get(addr.toLowerCase())?.unreadCount ?? 0,
					inboxCount:
						mailboxByEmail.get(addr.toLowerCase())?.inboxCount ?? 0,
				}))
			: mailboxes;
	}, [isConfigured, emailAddresses, mailboxes]);

	// Build domain options with per-domain mailbox & unread counts for scalable switcher
	const domainOptions = useMemo<DomainOption[]>(() => {
		const counts = new Map<
			string,
			{ mailboxCount: number; unreadCount: number }
		>();
		for (const acc of accounts) {
			const atIdx = acc.email.lastIndexOf("@");
			if (atIdx < 0) continue;
			const dom = acc.email.slice(atIdx + 1).toLowerCase();
			const entry = counts.get(dom) || { mailboxCount: 0, unreadCount: 0 };
			entry.mailboxCount += 1;
			entry.unreadCount += acc.unreadCount ?? 0;
			counts.set(dom, entry);
		}
		return domains.map((d) => {
			const stat = counts.get(d.toLowerCase());
			return {
				domain: d,
				mailboxCount: stat?.mailboxCount ?? 0,
				unreadCount: stat?.unreadCount ?? 0,
			};
		});
	}, [domains, accounts]);

	const allUnreadCount = useMemo(
		() => accounts.reduce((sum, acc) => sum + (acc.unreadCount ?? 0), 0),
		[accounts],
	);

	const filteredAccounts =
		domainFilter === "all"
			? accounts
			: accounts.filter((account) =>
					account.email.toLowerCase().endsWith(`@${domainFilter}`),
				);
	const searchedAccounts = mailboxSearch.trim()
		? filteredAccounts.filter((account) => {
				const query = mailboxSearch.trim().toLowerCase();
				return (
					account.email.toLowerCase().includes(query) ||
					account.name.toLowerCase().includes(query)
				);
			})
		: filteredAccounts;
	const visibleAccounts = searchedAccounts.slice(
		(mailboxPage - 1) * MAILBOX_PAGE_SIZE,
		mailboxPage * MAILBOX_PAGE_SIZE,
	);
	const totalUnreadCount = searchedAccounts.reduce(
		(sum, account) => sum + (account.unreadCount ?? 0),
		0,
	);
	const totalInboxCount = searchedAccounts.reduce(
		(sum, account) => sum + (account.inboxCount ?? 0),
		0,
	);

	const isLoading = !configData;

	const mailboxSummary = (unreadCount = 0, inboxCount = 0) => {
		if (unreadCount > 0) {
			return `${unreadCount} unread · ${inboxCount} conversation${inboxCount === 1 ? "" : "s"}`;
		}
		return `${inboxCount} conversation${inboxCount === 1 ? "" : "s"}`;
	};

	const allInboxLink = (status?: "unread" | "starred") => {
		const params = new URLSearchParams();
		if (domainFilter !== "all") params.set("domain", domainFilter);
		if (status) params.set("status", status);
		const query = params.toString();
		return `/all/emails/inbox${query ? `?${query}` : ""}`;
	};

	const pageStart =
		searchedAccounts.length === 0
			? 0
			: (mailboxPage - 1) * MAILBOX_PAGE_SIZE + 1;
	const pageEnd = Math.min(
		mailboxPage * MAILBOX_PAGE_SIZE,
		searchedAccounts.length,
	);

	return (
		<div className="min-h-screen bg-kumo-recessed">
			<div className="mx-auto max-w-6xl px-4 py-6 md:px-8 md:py-8">
				{/* Top Header */}
				<header className="mb-6 flex flex-wrap items-center justify-between gap-3">
					<div className="min-w-0 flex items-center gap-3 flex-wrap">
						<h1 className="text-3xl font-bold tracking-tight">
							<button
								type="button"
								onClick={handleResetHome}
								className="cursor-pointer bg-transparent border-0 p-0 text-left text-3xl font-bold tracking-tight text-kumo-default hover:text-kumo-brand transition-colors select-none focus:outline-none"
								title="Về trang chủ và xóa tất cả bộ lọc (Reset filters)"
							>
								Mailboxes
							</button>
						</h1>
						{domains.length > 0 && (
							<RouterLink
								to="/domains"
								className="inline-flex items-center gap-1.5 rounded-full border border-kumo-line bg-kumo-base px-3 py-1 text-sm font-medium text-kumo-subtle no-underline transition-colors hover:border-kumo-default/35 hover:text-kumo-default"
								title="Manage domains in Domain Hub"
							>
								<GlobeHemisphereWestIcon size={15} />
								<span className="tabular-nums">
									{domains.length} domain{domains.length === 1 ? "" : "s"}
								</span>
							</RouterLink>
						)}
						{hasActiveFilters && (
							<button
								type="button"
								onClick={handleResetHome}
								className="inline-flex items-center gap-1.5 rounded-full border border-kumo-line bg-kumo-fill px-3 py-1 text-sm font-medium text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default transition-colors cursor-pointer"
								title="Xóa tất cả bộ lọc và tìm kiếm"
							>
								<XIcon size={13} />
								<span>Reset filters</span>
							</button>
						)}
					</div>
					<div className="flex items-center gap-2.5 shrink-0">
						<Button
							variant="secondary"
							icon={<GlobeHemisphereWestIcon size={16} />}
							onClick={() => navigate("/domains")}
						>
							Domain Hub
						</Button>
						{!isConfigured && (
							<Button
								variant="primary"
								icon={<PlusIcon size={16} />}
								onClick={() => setIsCreateOpen(true)}
							>
								New Mailbox
							</Button>
						)}
					</div>
				</header>

				{/* Unified Search & Domain Filter Bar */}
				<section
					aria-label="Search and filter"
					className="mb-6 rounded-xl border border-kumo-line bg-kumo-base p-4 shadow-xs space-y-3"
				>
					<form
						className="flex gap-2.5"
						onSubmit={(event) => {
							event.preventDefault();
							const q = emailSearch.trim();
							if (!q) return;
							const params = new URLSearchParams({ q });
							if (domainFilter !== "all") params.set("domain", domainFilter);
							navigate(`/all/emails/inbox?${params}`, {
								state: { from: `${location.pathname}${location.search}` },
							});
						}}
					>
						<div className="min-w-0 flex-1 relative flex items-center">
							<MagnifyingGlassIcon
								size={16}
								className="pointer-events-none absolute left-3 text-kumo-subtle z-10"
							/>
							<Input
								aria-label="Search email content"
								placeholder={
									domainFilter === "all"
										? "Search email sender, subject or content across all domains..."
										: `Search emails in ${domainFilter}...`
								}
								value={emailSearch}
								onChange={(event) => setEmailSearch(event.target.value)}
								onCompositionStart={() => {
									isEmailComposingRef.current = true;
								}}
								onCompositionEnd={(event) => {
									isEmailComposingRef.current = false;
									setEmailSearch(event.currentTarget.value);
								}}
								className="w-full pl-9 pr-9 text-sm"
							/>
							{emailSearch && (
								<button
									type="button"
									onClick={() => setEmailSearch("")}
									className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-kumo-subtle hover:text-kumo-default hover:bg-kumo-tint transition-colors cursor-pointer bg-transparent border-0"
									aria-label="Clear email search"
								>
									<XIcon size={15} />
								</button>
							)}
						</div>
						<Button type="submit" variant="secondary">
							Search emails
						</Button>
					</form>

					<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
						<div className="relative flex items-center">
							<FunnelSimpleIcon
								size={16}
								className="pointer-events-none absolute left-3 text-kumo-subtle z-10"
							/>
							<Input
								aria-label="Search mailboxes"
								placeholder="Filter mailboxes by address or name..."
								value={mailboxInput}
								onChange={(event) => setMailboxInput(event.target.value)}
								onCompositionStart={() => {
									isMailboxComposingRef.current = true;
								}}
								onCompositionEnd={(event) => {
									isMailboxComposingRef.current = false;
									setMailboxInput(event.currentTarget.value);
									setMailboxFilter("mailbox", event.currentTarget.value);
								}}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										setMailboxFilter("mailbox", mailboxInput);
									}
								}}
								className="w-full pl-9 pr-9 text-sm"
							/>
							{mailboxInput && (
								<button
									type="button"
									onClick={() => {
										setMailboxInput("");
										setMailboxFilter("mailbox", "");
									}}
									className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-kumo-subtle hover:text-kumo-default hover:bg-kumo-tint transition-colors cursor-pointer bg-transparent border-0"
									aria-label="Clear mailbox search"
								>
									<XIcon size={15} />
								</button>
							)}
						</div>

						{domains.length > 1 && (
							<DomainFilterCombobox
								domains={domainOptions}
								value={domainFilter}
								onChange={(val) => setMailboxFilter("domain", val)}
								allLabel="All Domains"
								totalMailboxCount={accounts.length}
								totalUnreadCount={allUnreadCount}
								ariaLabel="Domain filter"
								align="right"
								size="md"
							/>
						)}
					</div>
				</section>

				{isLoading ? (
					<div className="flex justify-center py-20">
						<Loader size="lg" />
					</div>
				) : searchedAccounts.length > 0 ? (
					<div className="space-y-4">
						{/* Unified Inbox & Quick Views */}
						<div className="space-y-3">
							<RouterLink
								to={allInboxLink()}
								state={{ from: `${location.pathname}${location.search}` }}
								className="group flex items-center gap-4 rounded-xl border border-kumo-line bg-kumo-base px-5 py-4 no-underline shadow-xs transition-all hover:border-kumo-default/30 hover:bg-kumo-tint"
							>
								<div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-kumo-fill text-kumo-default">
									<EnvelopeIcon size={22} />
								</div>
								<div className="min-w-0 flex-1">
									<div className="flex items-center gap-2">
										<span className="text-base font-semibold text-kumo-default truncate">
											{domainFilter === "all"
												? "All inboxes"
												: `All inboxes · ${domainFilter}`}
										</span>
									</div>
									<div className="text-sm text-kumo-subtle mt-0.5 tabular-nums">
										{searchedAccounts.length} mailbox
										{searchedAccounts.length === 1 ? "" : "es"} ·{" "}
										{mailboxSummary(totalUnreadCount, totalInboxCount)}
									</div>
								</div>
								{totalUnreadCount > 0 && (
									<div className="rounded-full bg-kumo-brand px-2.5 py-0.5 text-sm font-semibold text-white tabular-nums">
										{totalUnreadCount}
									</div>
								)}
								<CaretRightIcon
									size={16}
									className="shrink-0 text-kumo-subtle transition-transform group-hover:translate-x-0.5"
								/>
							</RouterLink>

							<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
								<RouterLink
									to={allInboxLink("unread")}
									state={{ from: `${location.pathname}${location.search}` }}
									className="flex items-center gap-3.5 rounded-xl border border-kumo-line bg-kumo-base px-4 py-3.5 no-underline transition-colors hover:border-kumo-default/30 hover:bg-kumo-tint"
								>
									<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-kumo-fill text-kumo-default">
										<EnvelopeOpenIcon size={18} />
									</div>
									<div className="min-w-0 flex-1">
										<div className="text-[15px] font-semibold text-kumo-default leading-tight">
											Unread
										</div>
										<div className="text-sm text-kumo-subtle mt-0.5">
											Needs attention
										</div>
									</div>
									{totalUnreadCount > 0 && (
										<div className="rounded-full bg-kumo-brand px-2.5 py-0.5 text-xs font-semibold text-white tabular-nums">
											{totalUnreadCount}
										</div>
									)}
								</RouterLink>
								<RouterLink
									to={allInboxLink("starred")}
									state={{ from: `${location.pathname}${location.search}` }}
									className="flex items-center gap-3.5 rounded-xl border border-kumo-line bg-kumo-base px-4 py-3.5 no-underline transition-colors hover:border-kumo-default/30 hover:bg-kumo-tint"
								>
									<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-kumo-fill text-kumo-warning">
										<StarIcon size={18} weight="fill" />
									</div>
									<div className="min-w-0 flex-1">
										<div className="text-[15px] font-semibold text-kumo-default leading-tight">
											Starred
										</div>
										<div className="text-sm text-kumo-subtle mt-0.5">
											Pinned threads
										</div>
									</div>
								</RouterLink>
								<RouterLink
									to={`/all/emails/trash${domainFilter !== "all" ? `?domain=${encodeURIComponent(domainFilter)}` : ""}`}
									state={{ from: `${location.pathname}${location.search}` }}
									className="flex items-center gap-3.5 rounded-xl border border-kumo-line bg-kumo-base px-4 py-3.5 no-underline transition-colors hover:border-kumo-default/30 hover:bg-kumo-tint"
								>
									<div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-kumo-fill text-kumo-subtle">
										<TrashIcon size={18} />
									</div>
									<div className="min-w-0 flex-1">
										<div className="text-[15px] font-semibold text-kumo-default leading-tight">
											All Trash
										</div>
										<div className="text-sm text-kumo-subtle mt-0.5">
											Thùng rác chung
										</div>
									</div>
								</RouterLink>
							</div>
						</div>

						{/* Mailboxes Directory Card */}
						<div className="overflow-hidden rounded-xl border border-kumo-line bg-kumo-base shadow-xs">
							<div className="flex items-center justify-between gap-2 border-b border-kumo-line bg-kumo-recessed/60 px-5 py-2.5 text-sm text-kumo-subtle">
								<span className="font-medium tabular-nums">
									Showing {pageStart}–{pageEnd} of {searchedAccounts.length}{" "}
									mailbox{searchedAccounts.length === 1 ? "" : "es"}
								</span>
								{domainFilter !== "all" && (
									<span className="inline-flex items-center gap-1.5 rounded-full border border-kumo-line bg-kumo-base px-2.5 py-0.5 text-xs font-medium text-kumo-default">
										<span>@{domainFilter}</span>
										<button
											type="button"
											onClick={() => setMailboxFilter("domain", "all")}
											aria-label={`Clear ${domainFilter} filter`}
											className="ml-0.5 text-kumo-subtle hover:text-kumo-default cursor-pointer bg-transparent border-0 p-0 flex items-center"
										>
											<XIcon size={12} />
										</button>
									</span>
								)}
							</div>

							{visibleAccounts.map((account, idx) => {
								const showEmailSeparately =
									account.name.trim().toLowerCase() !==
									account.email.trim().toLowerCase();

								return (
									<RouterLink
										key={account.id}
										to={`/mailbox/${account.id}`}
										state={{
											from: `${location.pathname}${location.search}`,
										}}
										className={`group flex items-center gap-4 px-5 py-3.5 no-underline transition-colors hover:bg-kumo-tint ${
											idx > 0 ? "border-t border-kumo-line" : ""
										}`}
									>
										<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-kumo-fill text-sm font-bold text-kumo-default">
											{account.name.charAt(0).toUpperCase()}
										</div>
										<div className="min-w-0 flex-1">
											<div className="text-[15px] font-semibold text-kumo-default truncate">
												{account.name}
											</div>
											<div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-kumo-subtle mt-0.5">
												{showEmailSeparately && (
													<>
														<span className="truncate">{account.email}</span>
														<span aria-hidden="true">·</span>
													</>
												)}
												<span className="tabular-nums shrink-0">
													{mailboxSummary(
														account.unreadCount,
														account.inboxCount,
													)}
												</span>
											</div>
										</div>
										{(account.unreadCount ?? 0) > 0 && (
											<div className="rounded-full bg-kumo-brand px-2.5 py-0.5 text-xs font-semibold text-white tabular-nums shrink-0">
												{account.unreadCount}
											</div>
										)}
										{!isConfigured && (
											<Button
												variant="ghost"
												size="sm"
												shape="square"
												icon={<TrashIcon size={16} />}
												aria-label={`Delete mailbox ${account.email}`}
												onClick={(e) => {
													e.preventDefault();
													e.stopPropagation();
													setMailboxToDelete({
														id: account.id,
														email: account.email,
													});
													setIsDeleteOpen(true);
												}}
											/>
										)}
									</RouterLink>
								);
							})}
						</div>

						{searchedAccounts.length > MAILBOX_PAGE_SIZE && (
							<div className="flex justify-center py-2">
								<Pagination
									page={mailboxPage}
									setPage={setMailboxPage}
									perPage={MAILBOX_PAGE_SIZE}
									totalCount={searchedAccounts.length}
								/>
							</div>
						)}
					</div>
				) : accounts.length > 0 ? (
					<div className="rounded-xl border border-kumo-line bg-kumo-base py-14 px-6 shadow-xs">
						<div className="flex flex-col items-center text-center">
							<div className="mb-3">
								<EnvelopeIcon
									size={44}
									weight="thin"
									className="text-kumo-subtle"
								/>
							</div>
							<h3 className="text-base font-semibold text-kumo-default mb-1.5">
								No matching mailboxes found
							</h3>
							<p className="text-sm text-kumo-subtle max-w-sm mb-5">
								{mailboxSearch
									? `No mailboxes matched "${mailboxSearch}"${domainFilter !== "all" ? ` in ${domainFilter}` : ""}.`
									: `No mailboxes found for ${domainFilter}.`}
							</p>
							<Button
								variant="secondary"
								icon={<XIcon size={14} />}
								onClick={handleResetHome}
							>
								Reset filters
							</Button>
						</div>
					</div>
				) : (
					<div className="rounded-xl border border-kumo-line bg-kumo-base py-16 px-6 shadow-xs">
						<div className="flex flex-col items-center text-center">
							<div className="mb-4">
								{domainFilter === "all" ? (
									<EnvelopeIcon
										size={48}
										weight="thin"
										className="text-kumo-subtle"
									/>
								) : (
									<GlobeHemisphereWestIcon
										size={48}
										weight="thin"
										className="text-kumo-subtle"
									/>
								)}
							</div>
							<h3 className="text-base font-semibold text-kumo-default mb-1.5">
								No mailboxes yet
							</h3>
							<p className="text-sm text-kumo-subtle max-w-sm mb-5">
								{isConfigured
									? "Your email routing is configured but no mailboxes have been created yet. They will appear here automatically."
									: "Create a mailbox to start sending and receiving emails with your domain."}
							</p>
							{!isConfigured && (
								<Button
									variant="primary"
									icon={<PlusIcon size={16} />}
									onClick={() => setIsCreateOpen(true)}
								>
									Create Mailbox
								</Button>
							)}
						</div>
					</div>
				)}
			</div>

			{/* Create Dialog */}
			<Dialog.Root open={isCreateOpen} onOpenChange={setIsCreateOpen}>
				<Dialog size="sm" className="p-6">
					<Dialog.Title className="text-base font-semibold mb-5">
						Create New Mailbox
					</Dialog.Title>
					<form onSubmit={handleCreate} className="space-y-4">
						{createError && (
							<Text variant="error" size="sm">
								{createError}
							</Text>
						)}
						<div>
							<span className="text-sm font-medium text-kumo-default mb-1.5 block">
								Email Address
							</span>
							<div className="flex items-center gap-2">
								<div className="flex-1 min-w-0">
									<Input
										aria-label="Address prefix"
										placeholder="info"
										size="sm"
										value={newPrefix}
										onChange={(e) => setNewPrefix(e.target.value)}
										required
									/>
								</div>
								<span className="text-sm text-kumo-subtle">@</span>
								{domains.length > 1 ? (
									<div className="flex-1 min-w-0">
										<DomainFilterCombobox
											domains={domains}
											value={selectedDomain}
											onChange={(val) => setSelectedDomain(val)}
											includeAll={false}
											ariaLabel="Domain"
											align="right"
										/>
									</div>
								) : (
									<span className="text-sm text-kumo-subtle">
										{selectedDomain || "no domain"}
									</span>
								)}
							</div>
						</div>
						<Input
							label="Display Name (optional)"
							placeholder="Info"
							size="sm"
							value={newName}
							onChange={(e) => setNewName(e.target.value)}
						/>
						<div className="flex justify-end gap-2 pt-2">
							<Dialog.Close
								render={(props) => (
									<Button {...props} variant="secondary" size="sm">
										Cancel
									</Button>
								)}
							/>
							<Button
								type="submit"
								variant="primary"
								size="sm"
								loading={isCreating}
								disabled={!selectedDomain}
							>
								Create
							</Button>
						</div>
					</form>
				</Dialog>
			</Dialog.Root>

			{/* Delete Dialog */}
			<Dialog.Root
				open={isDeleteOpen}
				onOpenChange={(open) => {
					setIsDeleteOpen(open);
					if (!open) setMailboxToDelete(null);
				}}
			>
				<Dialog size="sm" className="p-6">
					<Dialog.Title className="text-base font-semibold mb-2">
						Delete Mailbox
					</Dialog.Title>
					<Dialog.Description className="text-kumo-subtle text-sm mb-5">
						Are you sure you want to delete{" "}
						<strong className="text-kumo-default">
							{mailboxToDelete?.email}
						</strong>
						? This action cannot be undone.
					</Dialog.Description>
					<div className="flex justify-end gap-2">
						<Dialog.Close
							render={(props) => (
								<Button {...props} variant="secondary" size="sm">
									Cancel
								</Button>
							)}
						/>
						<Button
							variant="destructive"
							size="sm"
							loading={isDeleting}
							onClick={handleDelete}
						>
							Delete
						</Button>
					</div>
				</Dialog>
			</Dialog.Root>
		</div>
	);
}
