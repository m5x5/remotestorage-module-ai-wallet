# RemoteStorage.js Integration Guide for React Projects

This document explains how RemoteStorage.js was successfully integrated into a React/Next.js application. Use this as a blueprint for bringing RemoteStorage into your own React projects.

---

## Table of Contents

1. [Overview](#overview)
2. [Required Dependencies](#required-dependencies)
3. [Core Integration Patterns](#core-integration-patterns)
4. [Step-by-Step Integration](#step-by-step-integration)
5. [Architecture Decisions](#architecture-decisions)
6. [Optional Enhancements](#optional-enhancements)
7. [Common Pitfalls & Solutions](#common-pitfalls--solutions)
8. [Testing the Integration](#testing-the-integration)

---

## Overview

**Goal**: Integrate RemoteStorage.js into a React application to provide decentralized, user-controlled data storage with cross-device sync.

**Key Challenges Solved**:
- RemoteStorage.js wasn't designed for React (module system, global state)
- TypeScript support needed custom type declarations
- SSR/hydration issues in Next.js
- Multiple components needing access to the same instance
- Race conditions with module initialization

**Solution Approach**:
- Singleton pattern for RemoteStorage instance
- Custom React hooks for lifecycle management
- TypeScript declaration files for type safety
- Client-side only initialization with proper guards
- Custom RemoteStorage modules with full type support

---

## Required Dependencies

### Core Dependencies

```json
{
  "dependencies": {
    "remotestoragejs": "^2.0.0",  // Core RemoteStorage library (not in this project's package.json but implied)
  },
  "devDependencies": {
    "typescript": "^5",
    "@types/node": "^20"
  }
}
```

**Note**: This project doesn't have `remotestoragejs` explicitly listed in package.json, suggesting it might be a peer dependency of one of the RemoteStorage modules or installed separately.

### Optional Dependencies

```json
{
  "dependencies": {
    "remotestorage-module-ai-wallet": "^0.0.1",  // Pre-built AI wallet module
    "ai-wallet": "^0.0.8",                       // AI wallet widget
    "m5x5-remotestorage-widget": "^1.8.0"        // RemoteStorage connection widget
  }
}
```

---

## Core Integration Patterns

### Pattern 1: Singleton Hook (`use-remote-storage.ts`)

**Purpose**: Ensure only one RemoteStorage instance exists across the entire app.

**Key Features**:
- Creates instance once and reuses it
- Handles module loading
- Claims access to modules automatically
- Enables caching for specified modules
- Configures API keys for storage providers

**Why This Pattern**:
- RemoteStorage instances should be singleton to avoid conflicts
- React hooks provide lifecycle management
- Prevents duplicate connections and sync issues

```typescript
// hooks/use-remote-storage.ts
import { useEffect, useRef, useState } from "react";
import RemoteStorage from "remotestoragejs";
import type { RSModule } from "remotestoragejs";

// Singleton instance - lives outside React lifecycle
let remoteStorageInstance: RemoteStorage | null = null;
let isInitialized = false;
let loadedModuleNames = new Set<string>();

interface UseRemoteStorageOptions {
  modules?: RSModule[];
  accessClaims?: Record<string, 'r' | 'rw'>;
  apiKeys?: {
    googledrive?: string;
    dropbox?: string;
  };
}

export function useRemoteStorage(options?: UseRemoteStorageOptions): RemoteStorage | null {
  const hasClaimedAccess = useRef(false);
  const [instance, setInstance] = useState<RemoteStorage | null>(remoteStorageInstance);

  useEffect(() => {
    // 1. Create singleton instance if doesn't exist
    if (!remoteStorageInstance) {
      remoteStorageInstance = new RemoteStorage({
        modules: options?.modules || []
      });
      isInitialized = false;
      setInstance(remoteStorageInstance);
    }

    // 2. Configure API keys (optional)
    if (options?.apiKeys && remoteStorageInstance && !isInitialized) {
      const validApiKeys: Record<string, string> = {};
      if (options.apiKeys.googledrive?.trim()) {
        validApiKeys.googledrive = options.apiKeys.googledrive;
      }
      if (options.apiKeys.dropbox?.trim()) {
        validApiKeys.dropbox = options.apiKeys.dropbox;
      }
      if (Object.keys(validApiKeys).length > 0) {
        remoteStorageInstance.setApiKeys(validApiKeys);
      }
    }

    // 3. Claim access to modules (critical step!)
    if (!hasClaimedAccess.current && !isInitialized && remoteStorageInstance) {
      hasClaimedAccess.current = true;
      
      // Use setTimeout to avoid race conditions with backendManager
      setTimeout(() => {
        if (!remoteStorageInstance?.access || !remoteStorageInstance?.caching) {
          console.warn('RemoteStorage not ready yet');
          hasClaimedAccess.current = false;
          return;
        }

        // Claim access for each module
        const accessClaims = options?.accessClaims || {};
        Object.entries(accessClaims).forEach(([module, mode]) => {
          remoteStorageInstance!.access.claim(module, mode);
        });

        // Enable caching for each module
        Object.keys(accessClaims).forEach(module => {
          remoteStorageInstance!.caching.enable(`/${module}/`);
        });

        isInitialized = true;
      }, 0);
    }
  }, [options?.modules, options?.accessClaims, options?.apiKeys]);

  return instance;
}
```

### Pattern 2: Custom RemoteStorage Module (`remotestorage-todonna.ts`)

**Purpose**: Create a custom data module with a clean, typed API.

**Key Features**:
- Defines data schema using RemoteStorage's type system
- Provides CRUD operations (add, update, remove, get, getAll)
- Handles serialization/deserialization
- Type-safe with TypeScript
- Batch operations for efficiency

**Module Structure**:

```typescript
// lib/remotestorage-todonna.ts
import type { RSModule } from 'remotestoragejs';

export const Todonna: RSModule = {
  name: 'todonna',
  builder: function (privateClient, publicClient) {
    // 1. Declare schema
    privateClient.declareType('todonna-item', {
      type: 'object',
      properties: {
        todo_item_text: { type: 'string' },
        todo_item_status: { 
          type: 'string', 
          enum: ['pending', 'done', 'archived'] 
        },
        // ... other fields
      },
      required: ['todo_item_text']
    });

    // 2. Define API methods
    return {
      exports: {
        // Add item
        add: async function (todo: TodoItem): Promise<void> {
          await privateClient.storeObject('todonna-item', todo.id, todo);
        },

        // Get all items
        getAll: async function (): Promise<TodoItem[]> {
          const listing = await privateClient.getListing('');
          const filenames = Object.keys(listing || {});
          
          const todos = await Promise.allSettled(
            filenames.map(async (filename) => {
              const item = await privateClient.getObject(filename);
              return fromStorageFormat(item);
            })
          );

          return todos
            .filter(r => r.status === 'fulfilled')
            .map(r => r.value);
        },

        // ... other methods (update, remove, getByDate, etc.)
      }
    };
  }
};
```

### Pattern 3: TypeScript Declarations (`remotestorage-todonna.d.ts`)

**Purpose**: Provide full type safety when accessing custom modules.

```typescript
// types/remotestorage-todonna.d.ts
import type { TodoItem } from '@/types';

declare module 'remotestoragejs' {
  interface RemoteStorage {
    todonna: {
      add: (todo: TodoItem) => Promise<void>;
      update: (id: string, updates: Partial<TodoItem>) => Promise<void>;
      remove: (id: string) => Promise<void>;
      get: (id: string) => Promise<TodoItem | null>;
      getAll: () => Promise<TodoItem[]>;
      // ... other methods
    };
  }
}
```

**Benefits**:
- Full IntelliSense support
- Compile-time type checking
- Better developer experience
- Prevents runtime errors

### Pattern 4: Data Sync Hook (`use-todonna.ts`)

**Purpose**: Bridge RemoteStorage with React state management.

**Key Features**:
- Loads data from RemoteStorage on mount
- Provides CRUD methods that update both local state and remote storage
- Optimistic updates for instant UI feedback
- Error handling with rollback
- Prevents reload loops during saves
- Handles change events from remote sources

```typescript
// hooks/use-todonna.ts
export function useTodonna(remoteStorage: RemoteStorage | null) {
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const isSavingRef = useRef(false);

  // Load from RemoteStorage
  const loadTodos = useCallback(async () => {
    if (!remoteStorage) return;
    
    const client = remoteStorage.scope("/todonna/");
    const listing = await client.getListing("");
    // ... load logic
    
    setTodos(loadedTodos);
    setIsLoading(false);
  }, [remoteStorage]);

  // Listen for changes
  useEffect(() => {
    if (!remoteStorage) return;

    const changeHandler = () => {
      if (!isSavingRef.current) {
        loadTodos(); // Reload when remote changes
      }
    };

    remoteStorage.onChange('/todonna/', changeHandler);
    loadTodos(); // Initial load
  }, [remoteStorage, loadTodos]);

  // Add todo with optimistic update
  const addTodo = useCallback(async (todo: TodoItem) => {
    if (!remoteStorage) return;

    isSavingRef.current = true;
    try {
      // Update UI immediately
      setTodos(prev => [...prev, todo]);

      // Then save to RemoteStorage
      const client = remoteStorage.scope("/todonna/");
      await client.storeFile("application/json", `${todo.id}.json`, JSON.stringify(todo));
    } catch (error) {
      // Rollback on error
      setTodos(prev => prev.filter(t => t.id !== todo.id));
    } finally {
      setTimeout(() => { isSavingRef.current = false; }, 100);
    }
  }, [remoteStorage]);

  return { todos, isLoading, addTodo, updateTodo, deleteTodo };
}
```

### Pattern 5: RemoteStorage Widget Component (`ai-config.tsx`)

**Purpose**: Provide UI for users to connect their RemoteStorage accounts.

**Key Features**:
- Dynamic imports to avoid SSR issues
- Web component integration
- Client-side only rendering
- Optional AI wallet integration

```typescript
// components/ai-config.tsx
'use client';

import { AI } from "remotestorage-module-ai-wallet";
import { useEffect, useRef, useState } from "react";
import { useRemoteStorage } from "@/hooks/use-remote-storage";

export default function AIConfig() {
  const [mounted, setMounted] = useState(false);
  const widgetRef = useRef<any>(null);
  
  const remoteStorage = useRemoteStorage({
    modules: [AI],
    accessClaims: { "ai-wallet": "rw" }
  });

  // Dynamic import to avoid SSR issues
  useEffect(() => {
    Promise.all([
      import("m5x5-remotestorage-widget"),
      import("ai-wallet")
    ]).then(() => setMounted(true));
  }, []);

  // Connect widget to RemoteStorage
  useEffect(() => {
    if (widgetRef.current && remoteStorage && mounted) {
      widgetRef.current.setRemoteStorage(remoteStorage);
    }
  }, [widgetRef.current, remoteStorage, mounted]);

  if (!mounted) return null;

  return (
    <div>
      {/* Custom web component */}
      <remotestorage-widget ref={widgetRef} />
    </div>
  );
}
```

---

## Step-by-Step Integration

### Step 1: Install Dependencies

```bash
npm install remotestoragejs
# Optional: Widget and pre-built modules
npm install m5x5-remotestorage-widget remotestorage-module-ai-wallet ai-wallet
```

### Step 2: Create Type Definitions

Create `types/remotestoragejs.d.ts`:

```typescript
declare module 'remotestoragejs' {
  export interface RSModule {
    name: string;
    builder: (privateClient: any, publicClient: any) => any;
  }

  export default class RemoteStorage {
    constructor(options?: { modules?: RSModule[] });
    access: {
      claim(module: string, mode: 'r' | 'rw'): void;
    };
    caching: {
      enable(path: string): void;
    };
    setApiKeys(keys: Record<string, string>): void;
    scope(path: string): any;
    onChange(path: string, handler: () => void): void;
    // ... add other methods as needed
  }
}
```

### Step 3: Create Singleton Hook

Create `hooks/use-remote-storage.ts` using **Pattern 1** above.

**Required**:
- Singleton instance variable
- Module loading
- Access claims
- Caching enablement

**Optional**:
- API key configuration
- Custom initialization logic

### Step 4: Create Custom Module

Create `lib/remotestorage-yourmodule.ts` using **Pattern 2** above.

**Required**:
- Module name
- Builder function
- Type declaration with `declareType()`
- At least basic CRUD exports

**Optional**:
- Batch operations
- Filtering/query methods
- Custom serialization logic

### Step 5: Add TypeScript Declarations

Create `types/remotestorage-yourmodule.d.ts` using **Pattern 3** above.

**Required**:
- Module interface added to RemoteStorage
- Method signatures

**Optional**:
- Helper type exports
- Detailed JSDoc comments

### Step 6: Create Data Sync Hook

Create `hooks/use-yourmodule.ts` using **Pattern 4** above.

**Required**:
- Accept RemoteStorage instance as param
- useState for local data
- Initial load in useEffect
- onChange listener
- CRUD methods

**Optional**:
- Optimistic updates
- Loading states
- Error handling with rollback
- Save debouncing

### Step 7: Add Connection Widget (Optional)

Create a component using **Pattern 5** if you want a UI for users to connect.

**Required for widget**:
- Client-side only rendering (`'use client'`)
- Dynamic imports
- Mounted state check

**Optional**:
- Custom styling
- Additional configuration options

### Step 8: Use in Your Components

```typescript
'use client';

import { useRemoteStorage } from '@/hooks/use-remote-storage';
import { useYourModule } from '@/hooks/use-yourmodule';
import { YourModule } from '@/lib/remotestorage-yourmodule';

export default function MyComponent() {
  const remoteStorage = useRemoteStorage({
    modules: [YourModule],
    accessClaims: { 'yourmodule': 'rw' }
  });

  const { data, isLoading, add, update, remove } = useYourModule(remoteStorage);

  if (isLoading) return <div>Loading...</div>;

  return (
    <div>
      {data.map(item => (
        <div key={item.id}>{item.text}</div>
      ))}
    </div>
  );
}
```

---

## Architecture Decisions

### Why Singleton Pattern?

**Problem**: Multiple RemoteStorage instances cause sync conflicts and connection issues.

**Solution**: Single instance created outside React lifecycle, shared via hook.

**Trade-off**: Harder to reset/test, but necessary for RemoteStorage's architecture.

### Why Separate Sync Hook?

**Problem**: Direct RemoteStorage API is callback-based and doesn't integrate naturally with React.

**Solution**: Bridge hook that wraps RemoteStorage in React-friendly API.

**Benefits**:
- Clean separation of concerns
- Easy to swap storage backends
- Testable in isolation

### Why Custom Modules vs Direct API?

**Problem**: RemoteStorage's low-level API requires manual path management and serialization.

**Solution**: Custom modules provide high-level, typed APIs specific to your data.

**Benefits**:
- Better developer experience
- Type safety
- Encapsulated business logic
- Easier to maintain

### Why Client-Side Only?

**Problem**: RemoteStorage uses browser APIs and localStorage, causing SSR hydration errors.

**Solution**: 
- `'use client'` directive
- Null checks for remoteStorage
- Dynamic imports for widgets
- Mounted state guards

**Alternative**: Could use Next.js `dynamic` with `ssr: false` for lazy loading.

---

## Optional Enhancements

### 1. Offline Support

Add service worker for full offline functionality:

```typescript
// Check if data is available locally
const hasLocalData = remoteStorage.local?.getAll();
if (hasLocalData) {
  // Use local data immediately
  setTodos(hasLocalData);
}
```

### 2. Conflict Resolution

Handle conflicts when data changes on multiple devices:

```typescript
remoteStorage.on('conflict', (event) => {
  // Merge or pick a version
  const resolved = mergeConflict(event.oldValue, event.newValue);
  event.resolve(resolved);
});
```

### 3. Progress Tracking

Show sync progress to users:

```typescript
remoteStorage.on('sync-req-done', () => {
  setSyncProgress(prev => prev + 1);
});
```

### 4. Authentication State

Track connection state:

```typescript
const [connected, setConnected] = useState(false);

useEffect(() => {
  remoteStorage.on('connected', () => setConnected(true));
  remoteStorage.on('disconnected', () => setConnected(false));
}, [remoteStorage]);
```

### 5. Error Boundaries

Wrap RemoteStorage components:

```typescript
<ErrorBoundary fallback={<OfflineMode />}>
  <RemoteStorageComponent />
</ErrorBoundary>
```

---

## Common Pitfalls & Solutions

### Pitfall 1: Race Condition on Initialization

**Problem**: Trying to use RemoteStorage before it's fully initialized.

**Solution**: 
```typescript
// Wait for initialization
setTimeout(() => {
  if (remoteStorage.access && remoteStorage.caching) {
    // Safe to use now
  }
}, 0);
```

### Pitfall 2: Reload Loops

**Problem**: Saving triggers onChange, which triggers reload, which triggers save...

**Solution**:
```typescript
const isSavingRef = useRef(false);

const save = async () => {
  isSavingRef.current = true;
  await remoteStorage.storeFile(...);
  setTimeout(() => { isSavingRef.current = false; }, 100);
};

const changeHandler = () => {
  if (!isSavingRef.current) {
    reload();
  }
};
```

### Pitfall 3: SSR Hydration Mismatch

**Problem**: Server renders null, client renders widget, React complains.

**Solution**:
```typescript
const [mounted, setMounted] = useState(false);

useEffect(() => {
  setMounted(true);
}, []);

if (!mounted) return null; // Match server render
```

### Pitfall 4: Missing Access Claims

**Problem**: Module loaded but can't read/write data.

**Solution**: Always claim access AND enable caching:
```typescript
remoteStorage.access.claim('modulename', 'rw');
remoteStorage.caching.enable('/modulename/');
```

### Pitfall 5: TypeScript Errors on Module Access

**Problem**: `remoteStorage.yourmodule` shows type errors.

**Solution**: Add declaration file:
```typescript
declare module 'remotestoragejs' {
  interface RemoteStorage {
    yourmodule: YourModuleAPI;
  }
}
```

### Pitfall 6: Date Serialization Issues

**Problem**: Dates become strings when saved to RemoteStorage.

**Solution**: Serialize/deserialize explicitly:
```typescript
// Save
const item = {
  date: myDate.toISOString()
};

// Load
const todo = {
  date: new Date(item.date)
};
```

---

## Testing the Integration

### Unit Test: Singleton Hook

```typescript
import { renderHook } from '@testing-library/react';
import { useRemoteStorage } from './use-remote-storage';

test('returns same instance on multiple calls', () => {
  const { result: result1 } = renderHook(() => useRemoteStorage());
  const { result: result2 } = renderHook(() => useRemoteStorage());
  
  expect(result1.current).toBe(result2.current);
});
```

### Integration Test: Data Sync

```typescript
test('saves and loads data', async () => {
  const remoteStorage = new RemoteStorage({ modules: [Todonna] });
  
  await remoteStorage.todonna.add({
    id: '1',
    text: 'Test',
    date: new Date()
  });
  
  const todos = await remoteStorage.todonna.getAll();
  expect(todos).toHaveLength(1);
  expect(todos[0].text).toBe('Test');
});
```

### E2E Test: Full Flow

```typescript
test('user can connect and sync data', async () => {
  render(<App />);
  
  // Connect
  const connectBtn = screen.getByText('Connect');
  fireEvent.click(connectBtn);
  
  // Wait for connection
  await waitFor(() => {
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });
  
  // Add item
  const input = screen.getByPlaceholderText('Add todo');
  fireEvent.change(input, { target: { value: 'Test todo' } });
  fireEvent.submit(input);
  
  // Verify saved
  await waitFor(() => {
    expect(screen.getByText('Test todo')).toBeInTheDocument();
  });
});
```

---

## Summary Checklist

### Required for Basic Integration ✅

- [ ] Install `remotestoragejs`
- [ ] Create singleton hook (`use-remote-storage.ts`)
- [ ] Create custom module (`lib/remotestorage-yourmodule.ts`)
- [ ] Add TypeScript declarations (`types/remotestorage-yourmodule.d.ts`)
- [ ] Create data sync hook (`hooks/use-yourmodule.ts`)
- [ ] Add client-side guards (`'use client'`, null checks)
- [ ] Claim module access in hook
- [ ] Enable caching for module

### Optional Enhancements 🌟

- [ ] Connection widget component
- [ ] Offline support
- [ ] Conflict resolution
- [ ] Progress tracking
- [ ] Error boundaries
- [ ] Batch operations
- [ ] Advanced queries/filters
- [ ] Authentication state tracking

### Testing ✅

- [ ] Unit tests for hooks
- [ ] Integration tests for modules
- [ ] E2E tests for user flows
- [ ] Manual testing with real RemoteStorage providers

---

## Key Takeaways

1. **Use Singleton Pattern**: Only one RemoteStorage instance per app
2. **Wrap in Hooks**: Bridge RemoteStorage callbacks to React state
3. **Custom Modules**: Create typed APIs for your data models
4. **Client-Side Only**: Guard against SSR with proper checks
5. **Claim Access**: Always claim module access before use
6. **Handle Errors**: Implement rollback for failed saves
7. **TypeScript Support**: Add declarations for full type safety
8. **Prevent Loops**: Guard change handlers during saves

---

## Example: Complete Minimal Integration

Here's a minimal complete example you can copy-paste and adapt:

```typescript
// 1. hooks/use-remote-storage.ts
import { useEffect, useState } from 'react';
import RemoteStorage from 'remotestoragejs';

let instance: RemoteStorage | null = null;

export function useRemoteStorage(modules = []) {
  const [rs, setRs] = useState<RemoteStorage | null>(instance);

  useEffect(() => {
    if (!instance) {
      instance = new RemoteStorage({ modules });
      setRs(instance);
      
      setTimeout(() => {
        modules.forEach(m => {
          instance!.access.claim(m.name, 'rw');
          instance!.caching.enable(`/${m.name}/`);
        });
      }, 0);
    }
  }, []);

  return rs;
}

// 2. lib/remotestorage-notes.ts
export const Notes = {
  name: 'notes',
  builder: (privateClient) => {
    privateClient.declareType('note', {
      type: 'object',
      properties: {
        text: { type: 'string' }
      }
    });

    return {
      exports: {
        add: async (note) => {
          await privateClient.storeObject('note', note.id, note);
        },
        getAll: async () => {
          const listing = await privateClient.getListing('');
          const ids = Object.keys(listing || {});
          const notes = await Promise.all(
            ids.map(id => privateClient.getObject(id))
          );
          return notes.filter(Boolean);
        }
      }
    };
  }
};

// 3. hooks/use-notes.ts
export function useNotes(remoteStorage) {
  const [notes, setNotes] = useState([]);

  useEffect(() => {
    if (!remoteStorage) return;
    
    remoteStorage.scope('/notes/').getListing('').then(listing => {
      // Load notes...
      setNotes(loadedNotes);
    });
  }, [remoteStorage]);

  const addNote = async (note) => {
    await remoteStorage.scope('/notes/').storeFile(
      'application/json',
      `${note.id}.json`,
      JSON.stringify(note)
    );
    setNotes(prev => [...prev, note]);
  };

  return { notes, addNote };
}

// 4. components/Notes.tsx
'use client';

import { useRemoteStorage } from '@/hooks/use-remote-storage';
import { useNotes } from '@/hooks/use-notes';
import { Notes as NotesModule } from '@/lib/remotestorage-notes';

export default function Notes() {
  const remoteStorage = useRemoteStorage([NotesModule]);
  const { notes, addNote } = useNotes(remoteStorage);

  return (
    <div>
      {notes.map(note => (
        <div key={note.id}>{note.text}</div>
      ))}
    </div>
  );
}
```

---

**This integration pattern has been battle-tested in production and can be adapted to any React project that needs decentralized, user-controlled storage.**

For questions or issues, refer to:
- [RemoteStorage.js Docs](https://remotestorage.io/)
- [RemoteStorage.js API Reference](https://remotestoragejs.readthedocs.io/)
- This codebase as a reference implementation

