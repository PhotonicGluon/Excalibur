from .structures import EncryptedRoute, RoutingTree

AUTH_ROUTING_TREE = RoutingTree(
    segment="auth",
    subtrees={
        "pop-demo": RoutingTree(
            segment="pop-demo",
            subtrees={
                "encrypted": RoutingTree(
                    segment="encrypted",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                )
            },
        ),
        "token": RoutingTree(
            segment="token",
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
    },
)
FILES_ROUTING_TREE = RoutingTree(
    segment="files",
    subtrees={
        # Under "file"
        "download": RoutingTree(
            segment="download",
            has_path_param=True,
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        "upload": RoutingTree(
            segment="upload",
            has_path_param=True,
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
        ),
        # Under "folder"
        "mkdir": RoutingTree(
            segment="mkdir",
            has_path_param=True,
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
        ),
        "list": RoutingTree(
            segment="list",
            has_path_param=True,
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        # In the root
        "check": RoutingTree(
            segment="check",
            subtrees={
                "names": RoutingTree(
                    segment="names",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                ),
                "item": RoutingTree(
                    segment="item",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                ),
                "dir": RoutingTree(
                    segment="dir",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                ),
            },
        ),
        "delete": RoutingTree(
            segment="delete",
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
        ),
        "count": RoutingTree(
            segment="count",
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        "all": RoutingTree(
            segment="all",
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        "move": RoutingTree(
            segment="move",
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
        ),
        "names": RoutingTree(
            segment="names",
            subtrees={
                "pending": RoutingTree(
                    segment="pending",
                    encrypted_routes={
                        "GET": EncryptedRoute(),
                    },
                ),
                "fill": RoutingTree(
                    segment="fill",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                ),
            },
        ),
        "rename": RoutingTree(
            segment="rename",
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
        ),
        "subtree": RoutingTree(
            segment="subtree",
            has_path_param=True,
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
    },
)
MERKLE_ROUTING_TREE = RoutingTree(
    segment="merkle",
    subtrees={
        "attestation": RoutingTree(
            segment="attestation",
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        "attestations": RoutingTree(
            segment="attestations",
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        "content-mac-inputs": RoutingTree(
            segment="content-mac-inputs",
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
        ),
        "dirty": RoutingTree(
            segment="dirty",
            encrypted_routes={
                "HEAD": EncryptedRoute(),
                "GET": EncryptedRoute(),
            },
        ),
        "migrate": RoutingTree(
            segment="migrate",
            encrypted_routes={
                "POST": EncryptedRoute(),
            },
            subtrees={
                "fill": RoutingTree(
                    segment="fill",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                ),
                "complete": RoutingTree(
                    segment="complete",
                    encrypted_routes={
                        "POST": EncryptedRoute(),
                    },
                ),
            },
        ),
        "mutate": RoutingTree(
            segment="mutate",
            encrypted_routes={
                "PUT": EncryptedRoute(),
            },
        ),
        "proof": RoutingTree(
            segment="proof",
            has_path_param=True,
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
        "state": RoutingTree(
            segment="state",
            encrypted_routes={
                "GET": EncryptedRoute(),
            },
        ),
    },
)
USERS_ROUTING_TREE = RoutingTree(
    segment="users",
    subtrees={
        "vault": RoutingTree(
            segment="vault",
            has_path_param=True,
            encrypted_routes={
                "GET": EncryptedRoute(),
                "PUT": EncryptedRoute(),
            },
        ),
    },
)

ROUTING_TREE = RoutingTree(
    segment="api",
    subtrees={
        "auth": AUTH_ROUTING_TREE,
        "files": FILES_ROUTING_TREE,
        "merkle": MERKLE_ROUTING_TREE,
        "users": USERS_ROUTING_TREE,
    },
)
