use async_graphql::{resolver_utils::EnumType, *};
use graphql_types::types::{LanguageTypeNode, UserPermission};
use repository::PermissionType;
use service::central_records::user::{CentralUser, CentralUserStore};

pub struct CentralUserNode {
    pub user: CentralUser,
}

#[Object]
impl CentralUserNode {
    pub async fn id(&self) -> &str {
        &self.user.user.id
    }

    pub async fn username(&self) -> &str {
        &self.user.user.username
    }

    pub async fn email(&self) -> &Option<String> {
        &self.user.user.email
    }

    pub async fn language(&self) -> LanguageTypeNode {
        LanguageTypeNode::from(self.user.user.language.clone())
    }

    pub async fn first_name(&self) -> &Option<String> {
        &self.user.user.first_name
    }

    pub async fn last_name(&self) -> &Option<String> {
        &self.user.user.last_name
    }

    pub async fn phone_number(&self) -> &Option<String> {
        &self.user.user.phone_number
    }

    pub async fn job_title(&self) -> &Option<String> {
        &self.user.user.job_title
    }

    /// An inactive user can't log in.
    pub async fn is_active(&self) -> bool {
        self.user.user.is_active
    }

    /// The server needs this user, so they can't be changed, deleted or lose stores or
    /// permissions here. They can be given more, and their password can be set.
    pub async fn is_protected(&self) -> bool {
        self.user.is_protected
    }

    /// The stores the user can log in to, by store code.
    pub async fn stores(&self) -> Vec<CentralUserStoreNode> {
        self.user
            .stores
            .iter()
            .cloned()
            .map(|store| CentralUserStoreNode { store })
            .collect()
    }
}

pub struct CentralUserStoreNode {
    pub store: CentralUserStore,
}

#[Object]
impl CentralUserStoreNode {
    pub async fn store_id(&self) -> &str {
        &self.store.store.id
    }

    pub async fn code(&self) -> &str {
        &self.store.store.code
    }

    pub async fn name(&self) -> &str {
        &self.store.store_name
    }

    pub async fn is_default(&self) -> bool {
        self.store.is_default
    }

    /// The user's permissions in the store, but store access, which having the store is, and
    /// those in a program.
    pub async fn permissions(&self) -> Vec<UserPermission> {
        self.store
            .permissions
            .iter()
            .filter_map(permission_to_graphql)
            .collect()
    }
}

#[derive(SimpleObject)]
pub struct CentralUserConnector {
    pub total_count: u32,
    pub nodes: Vec<CentralUserNode>,
}

/// Both name a permission as the database writes it.
pub fn permission_to_graphql(permission: &PermissionType) -> Option<UserPermission> {
    UserPermission::items()
        .iter()
        .find(|item| item.name == permission.as_ref())
        .map(|item| item.value)
}

pub fn permission_from_graphql(permission: UserPermission) -> Option<PermissionType> {
    let name = UserPermission::items()
        .iter()
        .find(|item| item.value == permission)?
        .name;
    PermissionType::known_iter().find(|known| known.as_ref() == name)
}

#[cfg(test)]
mod tests {
    use super::*;

    // A permission missing from either side couldn't be shown or set.
    #[test]
    fn every_permission_maps_both_ways() {
        for permission in PermissionType::known_iter() {
            let graphql = permission_to_graphql(&permission);
            assert!(graphql.is_some(), "{permission:?} has no UserPermission");
            assert_eq!(graphql.and_then(permission_from_graphql), Some(permission));
        }
        for item in UserPermission::items() {
            assert!(
                permission_from_graphql(item.value).is_some(),
                "{} has no PermissionType",
                item.name
            );
        }
    }
}
