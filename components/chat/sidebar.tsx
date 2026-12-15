"use client";

import {
  ArrowRightIcon,
  BotIcon,
  EllipsisIcon,
  FolderKanbanIcon,
  InboxIcon,
  BookOpenIcon,
  ListChecksIcon,
  LibraryIcon,
  NewChatIcon,
  NewspaperIcon,
  PanelLeftIcon,
  PlusIcon,
  SearchIcon,
  TargetIcon,
  Trash2Icon,
  WalletIcon,
  ZapIcon } from "@/components/ui/icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  AuthDisplayLoggedIn,
  AuthDisplayLoggedOut } from "@/components/auth/auth-display";
import { UserMenu } from "@/components/auth/user-menu";
import { PearlIcon } from "@/components/icons";
import { openGlobalSearch } from "@/components/search/global-search-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type {
  ChatListItem,
  SetupStatus,
  SidebarAgentItem,
  Viewer } from "@/lib/chat/types";
import { cn } from "@/lib/utils";

const activeRowClass = "bg-muted/50 text-foreground hover:bg-muted/60";
const inactiveRowClass = "text-muted-foreground hover:bg-muted/50 hover:text-foreground";

export function ChatSidebar({
  activeChatId,
  agents = [],
 className,
  chats,
  hasMoreChats = false,
  isLoadingChats = false,
  isLoadingMore = false,
  onDeleteChat,
  onLoadMoreChats,
  onNavigate,
  onNewChat,
  onSignIn,
  onToggleSidebar,
  setupStatus,
  viewer }: {
  readonly activeChatId: string | null;
  readonly agents?: readonly SidebarAgentItem[];
 readonly className?: string;
  readonly chats: readonly ChatListItem[];
  readonly hasMoreChats?: boolean;
  readonly isLoadingChats?: boolean;
  readonly isLoadingMore?: boolean;
  readonly onDeleteChat: (chatId: string) => void | Promise<void>;
  readonly onLoadMoreChats?: () => void | Promise<void>;
  readonly onNavigate?: (chatId?: string | null) => void;
  readonly onNewChat: () => void;
  readonly onSignIn?: () => void;
  readonly onToggleSidebar?: () => void;
  readonly setupStatus: SetupStatus;
  readonly viewer: Viewer | null;
}) {
  const authDisabled = !setupStatus.appReady;
  const pathname = usePathname();
  // "New chat" is only active while actually viewing an empty chat —
  // activeChatId is also null on /tasks and /settings/*, which shouldn't
  // light it up.
  const onChatRoute = pathname === "/" || pathname?.startsWith("/chat") || false;
  const newSessionActive = activeChatId === null && onChatRoute;
  const tasksActive = pathname?.startsWith("/tasks") ?? false;
  const responsibilitiesActive = pathname?.startsWith("/responsibilities") ?? false;
  const feedActive = pathname?.startsWith("/feed") ?? false;
  const goalsActive = pathname?.startsWith("/goals") ?? false;
  const automationsActive = pathname?.startsWith("/automations") ?? false;
  const libraryActive = pathname?.startsWith("/library") ?? false;
  const wikiActive = pathname?.startsWith("/wiki") ?? false;
  const projectsActive = pathname?.startsWith("/projects") ?? false;
  const financesActive = pathname?.startsWith("/finances") ?? false;
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;

    if (!sentinel || !hasMoreChats || !onLoadMoreChats) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isLoadingMore) {
          void onLoadMoreChats();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(sentinel);

    return () => observer.disconnect();
  }, [hasMoreChats, isLoadingMore, onLoadMoreChats]);

  return (
    <aside
 className={cn(
        "flex h-full w-64 shrink-0 flex-col border-r border-border bg-background",
 className,
      )}
    >
 <div className="flex flex-col gap-1 px-2 pt-2 pb-2">
 <div className="flex items-center justify-between">
          <button
            aria-label="New chat"
 className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            onClick={() => {
              onNewChat();
              onNavigate?.(null);
            }}
            type="button"
          >
 <PearlIcon className="size-6 text-foreground" />
          </button>
          {onToggleSidebar ? (
            <Button
              aria-label="Close sidebar"
 className="text-muted-foreground/55 hover:text-muted-foreground"
              onClick={onToggleSidebar}
              size="icon-sm"
              type="button"
              variant="ghost"
            >
 <PanelLeftIcon className="size-4" />
            </Button>
          ) : null}
        </div>
        {/* New chat: first item in the list, styled like the chat rows. */}
        <button
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            newSessionActive ? activeRowClass : inactiveRowClass,
          )}
          onClick={() => {
            onNewChat();
            onNavigate?.(null);
          }}
          type="button"
        >
 <NewChatIcon className="size-4" />
          New chat
        </button>
        <button
          className={cn(
            "flex h-8 items-center justify-between gap-2 rounded-md px-2 text-left text-sm transition-colors",
            inactiveRowClass,
          )}
          onClick={openGlobalSearch}
          type="button"
        >
          <span className="flex items-center gap-2">
            <SearchIcon className="size-4" />
            Search
          </span>
          <kbd className="rounded border border-border px-1 py-0.5 font-mono text-[10px] text-muted-foreground/75">
            ⌘K
          </kbd>
        </button>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            projectsActive ? activeRowClass : inactiveRowClass,
          )}
          href="/projects"
        >
 <FolderKanbanIcon className="size-4" />
          Projects
        </Link>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            financesActive ? activeRowClass : inactiveRowClass,
          )}
          href="/finances"
        >
 <WalletIcon className="size-4" />
          Finances
        </Link>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            feedActive ? activeRowClass : inactiveRowClass,
          )}
          href="/feed"
        >
 <NewspaperIcon className="size-4" />
          Feed
        </Link>
        {/* Tasks inbox: styled like the chat rows but anchored to its own
            route rather than the chat list. */}
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            tasksActive ? activeRowClass : inactiveRowClass,
          )}
          href="/tasks"
        >
 <InboxIcon className="size-4" />
          Tasks
        </Link>
        <Link
          className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            responsibilitiesActive ? activeRowClass : inactiveRowClass,
          )}
          href="/responsibilities"
        >
          <ListChecksIcon className="size-4" />
          Responsibilities
        </Link>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            goalsActive ? activeRowClass : inactiveRowClass,
          )}
          href="/goals"
        >
 <TargetIcon className="size-4" />
          Goals
        </Link>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            automationsActive ? activeRowClass : inactiveRowClass,
          )}
          href="/automations"
        >
 <ZapIcon className="size-4" />
          Automations
        </Link>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            libraryActive ? activeRowClass : inactiveRowClass,
          )}
          href="/library"
        >
 <LibraryIcon className="size-4" />
          Library
        </Link>
        <Link
 className={cn(
            "flex h-8 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors",
            wikiActive ? activeRowClass : inactiveRowClass,
          )}
          href="/wiki"
        >
 <BookOpenIcon className="size-4" />
          Wiki
        </Link>
      </div>

 <div className="flex-1 overflow-y-auto px-2 py-2">
        {viewer ? (
 <div className="mb-3">
 <div className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">
              Agents
            </div>
            {agents.length ? (
              <div>
                {agents.map((agent) => {
                  const active = activeChatId === agent.chatId;
                  return (
                    <Link
 className={cn(
                        "mb-0.5 flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-sm transition-colors",
                        active ? activeRowClass : inactiveRowClass,
                      )}
                      href={`/chat/${agent.chatId}`}
                      key={agent.id}
                      onClick={() => onNavigate?.(agent.chatId)}
                    >
 <BotIcon className="size-4 shrink-0" />
 <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                      {agent.projectName ? (
 <span className="max-w-[40%] truncate text-[11px] text-muted-foreground">
                          {agent.projectName}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            ) : (
 <p className="px-2 py-1 text-xs text-muted-foreground">
                No agents yet
              </p>
            )}
            <Link
 className="mt-0.5 flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
              href="/agents"
              onClick={() => onNavigate?.()}
            >
 <PlusIcon className="size-4" />
              Add agent
            </Link>
          </div>
        ) : null}

        {chats.length ? (
          <div>
 <div className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">
              Chats
            </div>
            {chats.map((chat) => {
              const active = activeChatId === chat.id;

              return (
                <div
 className={cn(
                    "group/session relative mb-0.5 rounded-md transition-colors hover:bg-muted/50 hover:text-foreground",
                    active ? activeRowClass : inactiveRowClass,
                  )}
                  key={chat.id}
                >
                  <Link
 className="flex h-8 min-w-0 items-center gap-2 px-2 pr-8 text-sm"
                    href={`/chat/${chat.id}`}
                    onClick={() => onNavigate?.(chat.id)}
                  >
 <span className="block min-w-0 flex-1 truncate">{chat.title}</span>
                    {chat.waitingForInput ? (
                      <span
                        aria-label="Waiting for your reply"
 className="size-1.5 shrink-0 rounded-full bg-amber-500"
                        title="Waiting for your reply"
                      />
                    ) : null}
 <span className="sr-only">Updated {formatHistoryTime(chat.updatedAt)}</span>
                  </Link>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        aria-label="Chat actions"
 className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 transition-opacity hover:bg-muted group-hover/session:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                        size="icon-xs"
                        type="button"
                        variant="ghost"
                      >
 <EllipsisIcon className="size-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" sideOffset={6}>
                      <DropdownMenuItem
                        onSelect={(event) => {
                          event.preventDefault();
                          void onDeleteChat(chat.id);
                        }}
                        variant="destructive"
                      >
 <Trash2Icon className="size-4" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              );
            })}
          </div>
        ) : null}
        {hasMoreChats ? (
 <div ref={sentinelRef} className="px-2 py-2">
            {isLoadingMore ? (
 <p className="text-xs text-muted-foreground">Loading more...</p>
            ) : (
              <button
 className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                onClick={() => void onLoadMoreChats?.()}
                type="button"
              >
                Load more
              </button>
            )}
          </div>
        ) : null}
      </div>

 <div className="border-t border-border px-2 py-3">
        {viewer ? (
          <UserMenu authMode={setupStatus.authMode} viewer={viewer} />
        ) : isLoadingChats ? (
          <>
            <AuthDisplayLoggedIn>
 <div className="h-8 rounded-md bg-muted/25" />
            </AuthDisplayLoggedIn>
            <AuthDisplayLoggedOut>
              <SidebarSignInButton
                authDisabled={false}
                onNavigate={onNavigate}
                onSignIn={onSignIn}
              />
            </AuthDisplayLoggedOut>
          </>
        ) : (
          <SidebarSignInButton
            authDisabled={authDisabled}
            onNavigate={onNavigate}
            onSignIn={onSignIn}
          />
        )}
      </div>
    </aside>
  );
}

function SidebarSignInButton({
  authDisabled,
  onNavigate,
  onSignIn }: {
  readonly authDisabled: boolean;
  readonly onNavigate?: (chatId?: string | null) => void;
  readonly onSignIn?: () => void;
}) {
  return (
    <button
 className="flex h-8 w-full items-center justify-between rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      disabled={authDisabled}
      onClick={() => {
        onSignIn?.();
        onNavigate?.();
      }}
      type="button"
    >
 <span className="min-w-0">Sign in</span>
 <ArrowRightIcon className="size-3.5" />
    </button>
  );
}

function formatHistoryTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short" }).format(new Date(value));
}
