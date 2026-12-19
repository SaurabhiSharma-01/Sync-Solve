import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

const RouterContext = createContext({
  pathname: "/",
  search: "",
  navigate: () => {},
});

/**
 * Lightweight zero-dependency History API router matching React Router ergonomics.
 * Works cleanly out of the box with Vite SPA fallback without requiring extra installs.
 */
export function BrowserRouter({ children }) {
  const [loc, setLoc] = useState(() => ({
    pathname: window.location.pathname || "/",
    search: window.location.search || "",
  }));

  useEffect(() => {
    const onPopState = () => {
      setLoc({
        pathname: window.location.pathname || "/",
        search: window.location.search || "",
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((to, options = {}) => {
    const raw = typeof to === "string" ? to : "/";
    const [pathPart, searchPart] = raw.split("?");
    const pathname = pathPart || "/";
    const search = searchPart ? `?${searchPart}` : "";
    const url = `${pathname}${search}`;

    if (options.replace) {
      window.history.replaceState({}, "", url);
    } else if (window.location.pathname + window.location.search !== url) {
      window.history.pushState({}, "", url);
    }
    setLoc({ pathname, search });
    if (!options.keepScroll) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, []);

  const value = useMemo(() => ({ ...loc, navigate }), [loc, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useLocation() {
  const { pathname, search } = useContext(RouterContext);
  return { pathname, search };
}

export function useNavigate() {
  const { navigate } = useContext(RouterContext);
  return navigate;
}

export function Link({ to, children, className, onClick, ...rest }) {
  const navigate = useNavigate();
  const handleClick = (e) => {
    if (onClick) onClick(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={handleClick} className={className} {...rest}>
      {children}
    </a>
  );
}
