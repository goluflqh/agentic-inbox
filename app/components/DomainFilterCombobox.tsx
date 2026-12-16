// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import {
	CaretDownIcon,
	CheckIcon,
	GlobeHemisphereWestIcon,
	MagnifyingGlassIcon,
	XIcon,
} from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface DomainOption {
	domain: string;
	mailboxCount?: number;
	unreadCount?: number;
	provider?: string;
}

interface DomainFilterComboboxProps {
	domains: Array<string | DomainOption>;
	value: string;
	onChange: (value: string) => void;
	/** Show an "All domains" option at the top (true for filter bars, false for form pickers). */
	includeAll?: boolean;
	allLabel?: string;
	totalMailboxCount?: number;
	totalUnreadCount?: number;
	placeholder?: string;
	ariaLabel?: string;
	align?: "left" | "right";
	className?: string;
	size?: "sm" | "md";
}

export default function DomainFilterCombobox({
	domains,
	value,
	onChange,
	includeAll = true,
	allLabel = "All domains",
	totalMailboxCount,
	totalUnreadCount,
	placeholder = "Search domains...",
	ariaLabel = "Filter by domain",
	align = "right",
	className = "",
	size = "sm",
}: DomainFilterComboboxProps) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [activeIndex, setActiveIndex] = useState(0);
	const isComposingRef = useRef(false);

	const containerRef = useRef<HTMLDivElement>(null);
	const triggerRef = useRef<HTMLButtonElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const listRef = useRef<HTMLDivElement>(null);
	const listboxId = useId();

	const normalizedOptions = useMemo<DomainOption[]>(() => {
		const seen = new Set<string>();
		const list: DomainOption[] = [];
		for (const item of domains) {
			const opt: DomainOption =
				typeof item === "string" ? { domain: item } : item;
			const key = opt.domain.toLowerCase();
			if (!key || seen.has(key)) continue;
			seen.add(key);
			list.push(opt);
		}
		return list.sort((a, b) => a.domain.localeCompare(b.domain));
	}, [domains]);

	const filteredOptions = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return normalizedOptions;
		return normalizedOptions.filter(
			(opt) =>
				opt.domain.toLowerCase().includes(q) ||
				(opt.provider && opt.provider.toLowerCase().includes(q)),
		);
	}, [normalizedOptions, query]);

	// Combined selectable items list for keyboard navigation
	const selectableItems = useMemo(() => {
		const items: Array<
			| { type: "all"; value: "all"; label: string }
			| { type: "domain"; value: string; option: DomainOption }
		> = [];
		if (includeAll && !query.trim()) {
			items.push({ type: "all", value: "all", label: allLabel });
		}
		for (const opt of filteredOptions) {
			items.push({
				type: "domain",
				value: opt.domain.toLowerCase(),
				option: opt,
			});
		}
		return items;
	}, [includeAll, query, allLabel, filteredOptions]);

	const normalizedValue = value.toLowerCase();
	const isFiltered = includeAll && normalizedValue !== "all" && normalizedValue !== "";
	const selectedOption = normalizedOptions.find(
		(opt) => opt.domain.toLowerCase() === normalizedValue,
	);

	// Close on click outside
	useEffect(() => {
		if (!open) return;
		const handlePointerDown = (event: MouseEvent) => {
			if (
				containerRef.current &&
				!containerRef.current.contains(event.target as Node)
			) {
				setOpen(false);
			}
		};
		document.addEventListener("mousedown", handlePointerDown);
		return () => document.removeEventListener("mousedown", handlePointerDown);
	}, [open]);

	// Focus search input when opening & reset query
	useEffect(() => {
		if (open) {
			setQuery("");
			const currentIdx = selectableItems.findIndex(
				(item) => item.value === normalizedValue,
			);
			setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
			requestAnimationFrame(() => {
				inputRef.current?.focus();
			});
		}
	}, [open]);

	// Keep activeIndex within bounds when filtering
	useEffect(() => {
		if (activeIndex >= selectableItems.length) {
			setActiveIndex(Math.max(0, selectableItems.length - 1));
		}
	}, [selectableItems.length, activeIndex]);

	// Scroll active option into view
	useEffect(() => {
		if (!open || !listRef.current) return;
		const activeEl = listRef.current.querySelector<HTMLElement>(
			`[data-option-index="${activeIndex}"]`,
		);
		activeEl?.scrollIntoView({ block: "nearest" });
	}, [activeIndex, open]);

	const selectValue = (nextValue: string) => {
		onChange(nextValue);
		setOpen(false);
		triggerRef.current?.focus();
	};

	const handleKeyDown = (event: React.KeyboardEvent) => {
		if (event.nativeEvent.isComposing || isComposingRef.current) return;
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setActiveIndex((prev) =>
				selectableItems.length === 0 ? 0 : (prev + 1) % selectableItems.length,
			);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			setActiveIndex((prev) =>
				selectableItems.length === 0
					? 0
					: (prev - 1 + selectableItems.length) % selectableItems.length,
			);
		} else if (event.key === "Enter") {
			event.preventDefault();
			const target = selectableItems[activeIndex];
			if (target) {
				selectValue(
					target.type === "all"
						? "all"
						: includeAll
							? target.option.domain.toLowerCase()
							: target.option.domain,
				);
			}
		} else if (event.key === "Escape") {
			event.preventDefault();
			setOpen(false);
			triggerRef.current?.focus();
		}
	};

	const heightClass = size === "sm" ? "h-8 text-xs" : "h-9 text-sm";

	return (
		<div ref={containerRef} className={`relative ${className}`}>
			<div
				className={`flex items-center rounded-lg border transition-colors ${
					isFiltered
						? "border-kumo-brand/50 bg-kumo-base ring-1 ring-kumo-brand/15"
						: "border-kumo-line bg-kumo-base hover:border-kumo-default/35"
				}`}
			>
				<button
					ref={triggerRef}
					type="button"
					role="combobox"
					aria-label={ariaLabel}
					aria-expanded={open}
					aria-controls={listboxId}
					aria-haspopup="listbox"
					onClick={() => setOpen((prev) => !prev)}
					className={`flex min-w-0 flex-1 items-center gap-2 px-2.5 ${heightClass} text-left cursor-pointer bg-transparent border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-kumo-brand/40 rounded-lg`}
				>
					<GlobeHemisphereWestIcon
						size={15}
						className={`shrink-0 ${isFiltered ? "text-kumo-brand" : "text-kumo-subtle"}`}
					/>
					<span
						className={`min-w-0 flex-1 truncate ${
							isFiltered
								? "font-semibold text-kumo-default"
								: "font-medium text-kumo-default"
						}`}
					>
						{isFiltered
							? selectedOption?.domain || value
							: includeAll
								? `${allLabel} (${normalizedOptions.length})`
								: selectedOption?.domain || value || "Select domain"}
					</span>
					{isFiltered && selectedOption?.mailboxCount !== undefined && (
						<span className="shrink-0 rounded-full bg-kumo-fill px-1.5 py-0.5 text-[11px] font-medium text-kumo-subtle tabular-nums">
							{selectedOption.mailboxCount}
						</span>
					)}
					{!isFiltered && (
						<CaretDownIcon
							size={13}
							className={`shrink-0 text-kumo-subtle transition-transform duration-150 ${
								open ? "rotate-180" : ""
							}`}
						/>
					)}
				</button>

				{isFiltered && (
					<button
						type="button"
						onClick={(e) => {
							e.stopPropagation();
							onChange("all");
						}}
						aria-label="Clear domain filter"
						title="Clear domain filter"
						className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default transition-colors cursor-pointer bg-transparent border-0"
					>
						<XIcon size={13} />
					</button>
				)}
			</div>

			{open && (
				<div
					className={`absolute top-full z-50 mt-1.5 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-kumo-line bg-kumo-base shadow-lg ${
						align === "right" ? "right-0" : "left-0"
					}`}
				>
					{/* Search header */}
					<div className="border-b border-kumo-line p-2.5">
						<div className="relative flex items-center">
							<MagnifyingGlassIcon
								size={15}
								className="pointer-events-none absolute left-2.5 text-kumo-subtle"
							/>
							<input
								ref={inputRef}
								type="text"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								onCompositionStart={() => {
									isComposingRef.current = true;
								}}
								onCompositionEnd={(e) => {
									isComposingRef.current = false;
									setQuery(e.currentTarget.value);
								}}
								onKeyDown={handleKeyDown}
								placeholder={placeholder}
								aria-label={placeholder}
								className="h-9 w-full rounded-lg border border-kumo-line bg-kumo-recessed pl-8 pr-7 text-sm text-kumo-default placeholder:text-kumo-subtle focus:border-kumo-brand focus:bg-kumo-base focus:outline-none"
							/>
							{query && (
								<button
									type="button"
									onClick={() => {
										setQuery("");
										inputRef.current?.focus();
									}}
									aria-label="Clear domain search"
									className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default cursor-pointer bg-transparent border-0"
								>
									<XIcon size={12} />
								</button>
							)}
						</div>
					</div>

					{/* Options list */}
					<div
						ref={listRef}
						id={listboxId}
						role="listbox"
						aria-label={ariaLabel}
						className="max-h-72 overflow-y-auto p-1.5 space-y-0.5"
					>
						{selectableItems.length === 0 ? (
							<div className="px-3 py-6 text-center text-xs text-kumo-subtle">
								No domains matching "{query}"
							</div>
						) : (
							selectableItems.map((item, index) => {
								const isSelected = item.value === normalizedValue;
								const isHighlighted = index === activeIndex;

								if (item.type === "all") {
									return (
										<div key="all">
											<button
												type="button"
												role="option"
												aria-selected={isSelected}
												data-option-index={index}
												onMouseEnter={() => setActiveIndex(index)}
												onClick={() => selectValue("all")}
												className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer border-0 ${
													isHighlighted
														? "bg-kumo-tint text-kumo-default"
														: "bg-transparent text-kumo-default hover:bg-kumo-tint"
												}`}
											>
												<span className="flex h-4 w-4 shrink-0 items-center justify-center">
													{isSelected && (
														<CheckIcon
															size={14}
															weight="bold"
															className="text-kumo-brand"
														/>
													)}
												</span>
												<span
													className={`min-w-0 flex-1 truncate ${
														isSelected ? "font-semibold" : "font-medium"
													}`}
												>
													{item.label}
												</span>
												<div className="flex items-center gap-1.5 shrink-0">
													{totalUnreadCount !== undefined &&
														totalUnreadCount > 0 && (
															<span className="rounded-full bg-kumo-brand px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
																{totalUnreadCount}
															</span>
														)}
													{totalMailboxCount !== undefined && (
														<span className="rounded-md bg-kumo-fill px-1.5 py-0.5 text-[11px] font-medium text-kumo-subtle tabular-nums">
															{totalMailboxCount}
														</span>
													)}
												</div>
											</button>
											<div className="my-1 border-t border-kumo-line" />
										</div>
									);
								}

								const { option } = item;
								return (
									<button
										key={option.domain}
										type="button"
										role="option"
										aria-selected={isSelected}
										data-option-index={index}
										onMouseEnter={() => setActiveIndex(index)}
										onClick={() =>
											selectValue(
												includeAll
													? option.domain.toLowerCase()
													: option.domain,
											)
										}
										className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer border-0 ${
											isHighlighted
												? "bg-kumo-tint text-kumo-default"
												: "bg-transparent text-kumo-default hover:bg-kumo-tint"
										}`}
									>
										<span className="flex h-4 w-4 shrink-0 items-center justify-center">
											{isSelected && (
												<CheckIcon
													size={14}
													weight="bold"
													className="text-kumo-brand"
												/>
											)}
										</span>
										<span
											className={`min-w-0 flex-1 truncate ${
												isSelected ? "font-semibold" : "font-normal"
											}`}
										>
											{option.domain}
										</span>
										<div className="flex items-center gap-1.5 shrink-0">
											{option.unreadCount !== undefined &&
												option.unreadCount > 0 && (
													<span className="rounded-full bg-kumo-brand px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
														{option.unreadCount}
													</span>
												)}
											{option.mailboxCount !== undefined && (
												<span className="rounded-md bg-kumo-fill px-1.5 py-0.5 text-[11px] font-medium text-kumo-subtle tabular-nums">
													{option.mailboxCount}
												</span>
											)}
										</div>
									</button>
								);
							})
						)}
					</div>

					{/* Footer summary */}
					<div className="flex items-center justify-between border-t border-kumo-line bg-kumo-recessed px-3 py-1.5 text-[11px] text-kumo-subtle">
						<span>
							{filteredOptions.length} of {normalizedOptions.length} domain
							{normalizedOptions.length === 1 ? "" : "s"}
						</span>
						<span className="hidden sm:inline">↑↓ navigate · ↵ select</span>
					</div>
				</div>
			)}
		</div>
	);
}
